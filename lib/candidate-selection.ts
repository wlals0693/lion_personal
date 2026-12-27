import type {Garment,Outfit,WearRecord} from './types';
import {outfitCandidates} from './outfit-evaluation';
import {designAssessment,type DesignFact} from './purchase-design';
import {personalizationScore,withoutDisliked} from './personalization';
import {contextualMatch,validChoice,type ContextChoice} from './context-choice';
export function candidateAssessment(o:Outfit,items:Garment[],styles:string[]=[],choices:ContextChoice[]=[],principles?:readonly string[]){
 const sourceItems=items.map(g=>(g.uncertainFields||[]).includes('color')?{...g,reviewed:false}:g);
 const facts=designAssessment(o,sourceItems,principles).facts;const reasons:{change:number;text:string;source?:DesignFact['source']}[]=facts.map(f=>({change:1,text:f.observation,source:f.source}));
 const parts=o.itemIds.map(id=>items.find(g=>g.id===id)!);
 const trusted=(g:Garment,k:string)=>g.reviewed===true&&!(g.uncertainFields||[]).includes(k);
 const top=parts.find(g=>g.category==='상의'),shoe=parts.find(g=>g.category==='신발');
 if(top&&shoe&&trusted(top,'type')&&trusted(shoe,'type')&&top.type==='sports_jersey'){
  if(shoe.type==='sneakers'&&['일상·산책','출근·등교'].includes(o.occasion))reasons.push({change:1,text:'등록된 스포츠 저지와 스니커즈를 일상·등교의 캐주얼 후보로 함께 살펴보는 앱 규칙이에요. '});
  if(shoe.type==='dress_shoes')reasons.push({change:-1,text:'스포츠 저지와 구두는 표현 방향이 달라 비교 대상으로 남겼어요. 앱의 약한 선별 규칙이며 탈락 이유는 아니에요.'});
 }
 const patterned=parts.filter(g=>trusted(g,'pattern')&&/그래픽|체크|스트라이프|꽃|플로럴/.test(g.pattern||''));
 if(patterned.length>1)reasons.push({change:-1,text:'확인한 패턴이 여러 부위에 있어 포인트가 적은 조합도 함께 비교해요. 앱 선별 규칙이며 어울리지 않는다는 판정은 아니에요.'});
 if(parts.some(g=>trusted(g,'style')&&styles.includes(g.style)))reasons.push({change:1,text:'직접 선택한 선호 스타일과 일치하는 옷이 포함돼요.'});
 if(contextualMatch(o,choices,items))reasons.push({change:3,text:'같은 상황과 나머지 옷을 고정했을 때 직접 선택한 대체 옷을 반영했어요.'});
 return {score:reasons.reduce((n,r)=>n+r.change,0),reasons};
}
export function selectCandidatePool(items:Garment[],occasion:string,anchor:string|undefined,offset=0,limit=36,options:{styles?:string[];choices?:ContextChoice[];likes?:string[];records?:WearRecord[];dislikes?:{itemIds:string[];occasion:string}[];principles?:readonly string[]}={}){
 const baseline=outfitCandidates(items,occasion,anchor,offset,limit),pool=new Map<string,Outfit>();
 for(let page=0;page<4;page++)for(const o of outfitCandidates(items,occasion,anchor,offset+page*36,36))pool.set(JSON.stringify([...o.itemIds].sort()),o);
 // Ensure an exact saved contextual swap is considered even beyond the sampled traversal.
 // At most 36 such rows: internal pool <= 4*36+36; output budgets remain unchanged.
 for(const row of (options.choices||[]).slice(-36).reverse()){
  if(row.occasion!==occasion||!validChoice(row,items))continue;
  const ids=[...row.fixedIds,row.toId].sort((a,b)=>['상의','하의','원피스','신발','아우터'].indexOf(items.find(g=>g.id===a)!.category)-['상의','하의','원피스','신발','아우터'].indexOf(items.find(g=>g.id===b)!.category));
  const cats=ids.map(id=>items.find(g=>g.id===id)!.category);
  if(ids.length<2||ids.length>4||new Set(cats).size!==cats.length||!cats.includes('신발')||(cats.includes('원피스')?(cats.includes('상의')||cats.includes('하의')):!cats.includes('상의')||!cats.includes('하의'))||(anchor&&!ids.includes(anchor)))continue;
  const o={id:'outfit:'+ids.join(':'),itemIds:ids,occasion,title:'내 옷으로 만든 코디'};pool.set(JSON.stringify([...ids].sort()),o);
 }
 const remaining=withoutDisliked([...pool.values()],options.dislikes),chosen:Outfit[]=[],represented=new Set<string>(),seenPairs=new Set<string>();
 const notes=new Map(remaining.map(o=>[o.id,candidateAssessment(o,items,options.styles,options.choices,options.principles)]));
 const historical=(o:Outfit)=>personalizationScore(o,options.likes||[],options.records||[]).total;
 let expandedPalette=false;
 while(remaining.length&&chosen.length<Math.max(1,Math.min(36,limit))){
  const fitting=remaining.filter(o=>new Set([...represented,...o.itemIds]).size<=24);
  if(!fitting.length){
    // Sparse traversal diagonals can exhaust the image budget before the row budget.
    // Recombine the already chosen palette once; never add another image or resample forever.
    if(expandedPalette)break;expandedPalette=true;
    for(const o of withoutDisliked(outfitCandidates(items.filter(g=>represented.has(g.id)),occasion,anchor,0,36),options.dislikes)){
      const k=JSON.stringify([...o.itemIds].sort());if(pool.has(k))continue;
      pool.set(k,o);remaining.push(o);notes.set(o.id,candidateAssessment(o,items,options.styles,options.choices,options.principles));
    }
    continue;
  }
  const novelty=(o:Outfit)=>{const pairs=o.itemIds.flatMap((a,i)=>o.itemIds.slice(i+1).map(b=>JSON.stringify([a,b].sort())));return o.itemIds.filter(id=>!represented.has(id)).length/o.itemIds.length*12+pairs.filter(k=>!seenPairs.has(k)).length/Math.max(1,pairs.length)*3;};
  fitting.sort((a,b)=>historical(b)-historical(a)||(notes.get(b.id)!.score+novelty(b))-(notes.get(a.id)!.score+novelty(a)));
  const next=fitting[0];chosen.push(next);remaining.splice(remaining.indexOf(next),1);next.itemIds.forEach(id=>represented.add(id));next.itemIds.forEach((a,i)=>next.itemIds.slice(i+1).forEach(b=>seenPairs.add(JSON.stringify([a,b].sort()))));
 }
 return {candidates:chosen,baseline,assessments:notes,examined:pool.size};
}
