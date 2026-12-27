import type {Garment,Outfit} from './types';import {colors} from './types';import {candidateAssessment} from './candidate-selection';import {designGuide} from './design-grounding';
const trusted=(g:Garment,k:'color'|'type')=>g.reviewed===true&&!(g.uncertainFields||[]).includes(k)&&(k==='color'?colors.includes(g.color)&&!['멀티컬러','잘 모르겠어요'].includes(g.color):!!g.type&&!['unknown','other'].includes(g.type));
export function productPartnerHint(product:Garment,g:Garment){if(!trusted(product,'color')||!trusted(g,'color'))return 0;return product.color===g.color||[product.color,g.color].sort().join('|')==='블랙|화이트'?1:0;}
export function purchaseSignature(parts:Garment[]){return JSON.stringify(parts.map(g=>trusted(g,'color')&&trusted(g,'type')?[g.category,g.type,g.color]:['id',g.id]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));}
export function purchaseCandidateAssessment(outfit:Outfit,product:Garment,parts:Garment[],preferredStyles:string[]=[],principles?:readonly string[]){
 const base=candidateAssessment(outfit,parts,preferredStyles,[],principles),reasons=[...base.reasons];
 // Reuse the same reviewed colour principles for product-centred dress/outer pairs too.
 // Do not infer the colour of an unknown third item or invent a 3-piece outfit.
 for(const kind of ['rhythm','emphasis']){
  const id=kind==='rhythm'?'usu-rhythm':'fit-emphasis';if(principles&&!principles.includes(id)||reasons.some(r=>r.source?.id===id))continue;
  const p=designGuide().reviewedPrinciples.find(p=>p.id===id);if(!p||!trusted(product,'color'))continue;
  const partner=parts.find(g=>g.id!==product.id&&trusted(g,'color')&&(kind==='rhythm'?g.color===product.color:[g.color,product.color].sort().join('|')==='블랙|화이트'));if(!partner)continue;
  reasons.push({change:1,text:`확인한 상품 색상 ${product.color} / 보유 ${partner.category} ${partner.color}. ${kind==='rhythm'?'같은 색 범주가 반복돼요.':'이 두 부위에 흑백 대비가 있어요.'}`,source:{id:p.id,title:p.sourceId==='fit-design'?'The Museum at FIT':'USU Extension',url:p.url,locator:p.locator}});
 }
 return {score:reasons.reduce((n,r)=>n+r.change,0),reasons};
}

// A narrow owner-requested purchase default, not a season/warmth inference.
export const confirmedLongKnit=(g:Garment)=>g.category==='상의'&&trusted(g,'type')&&g.type==='knit_sweater'&&g.sleeve==='long'&&!(g.uncertainFields||[]).includes('sleeve');
export const confirmedShorts=(g:Garment)=>g.category==='하의'&&trusted(g,'type')&&g.type==='shorts';
export const excludedPurchaseDefault=(parts:Garment[])=>parts.some(confirmedLongKnit)&&parts.some(confirmedShorts);
export const confirmedLongBottom=(g:Garment)=>g.category==='하의'&&trusted(g,'type')&&['trousers','jeans'].includes(g.type!);
