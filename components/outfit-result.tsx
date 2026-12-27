'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowRight,Heart,CalendarDays} from 'lucide-react';
import type {Garment,Outfit} from '@/lib/types';
import {localDate,uid} from '@/lib/utils';
import {evaluationForDisplay} from '@/lib/explanation-policy';
import {useWardrobe} from './store';
import {CollectionButton} from './collections';
import {GarmentImage,OutfitCollage} from './ui';
export function OutfitResult({outfit,items,index,total,onNext,onLike,onDislike}:{outfit:Outfit;items:Garment[];index:number;total:number;onNext:()=>void;onLike?:(id:string)=>void;onDislike?:()=>void}){
 const {state,update,notify}=useWardrobe(),router=useRouter();
 const value=outfit.evaluation&&evaluationForDisplay(outfit.evaluation);
 const planned=state.records.find(r=>r.date===localDate()&&JSON.stringify([...r.itemIds].sort())===JSON.stringify([...outfit.itemIds].sort()));
 function wear(){
  if(planned){router.push('/records?edit='+planned.id);return;}
  const row={id:uid('wear'),date:localDate(),itemIds:outfit.itemIds,status:'planned' as const,note:''};
  if(update(s=>({...s,records:[row,...s.records]}))){notify('오늘 입을 예정으로 저장했어요.');router.push('/records?edit='+row.id);}
 }
 return <article className="outfit-detail-layout outfit-result-view" data-testid="ai-outfit-card" data-item-ids={outfit.itemIds.join(',')}>
  <OutfitCollage outfit={outfit} items={items} large/>
  <section>
   <p className="caption" role="status" aria-live="polite">{outfit.evaluation?.selectionRank||index+1}순위 코디 · {index+1} / {total}</p>
   <h2>{outfit.itemIds.map(id=>items.find(g=>g.id===id)?.name).join(' + ')}</h2>
   {value&&<div className="outfit-explanation"><p><strong>선정 이유</strong> {value.reasons[0]?.observation}</p><p><strong>이 코디의 장점</strong> {value.contextReason}</p></div>}
   <div className="outfit-item-list">{outfit.itemIds.map(id=>{const g=items.find(g=>g.id===id);return g&&<Link key={id} href={'/wardrobe/'+id}><GarmentImage item={g}/><span><small>{g.category}</small>{g.name}</span><ArrowRight size={16}/></Link>;})}</div>
   <CollectionButton outfit={outfit}/>
   <button className="button primary full" onClick={wear}><CalendarDays size={17}/>{planned?'오늘 저장한 기록 보기':'오늘 입을래요'}</button>
   <p className="caption">입을 예정으로 저장해요. 실제 착용 기록과는 구분돼요.</p>
   <div className="button-row">{onLike&&<button className="button secondary" aria-pressed={state.likes.includes(outfit.id)} onClick={()=>onLike(outfit.id)}><Heart size={17}/>{state.likes.includes(outfit.id)?'좋아요 저장됨':'코디 좋아요'}</button>}<button className="button secondary" disabled={total<2} onClick={onNext}>다음 코디<ArrowRight size={16} aria-hidden="true"/></button></div>
   {onDislike&&<button className="text-button" onClick={onDislike}>이 조합은 별로예요</button>}
  </section>
 </article>;
}
