'use client';
import { readLastOutfit } from '@/lib/last-outfit';
import { CollectionButton } from './collections';
import { useState } from 'react';
import {outfitMoods} from '@/lib/outfit-moods';
import {OutfitResult} from './outfit-result';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Heart, RefreshCw, Sparkles, Pin, Check, CalendarDays } from 'lucide-react';
import type { Outfit } from '@/lib/types';
import { recommendationDecision } from '@/lib/outfit-evaluation';
import { feedbackKey } from '@/lib/personalization';
import { localDate, toggleValue, uid } from '@/lib/utils';
import { useWardrobe } from './store';
import { AiOutfitEvaluator, EvaluationSummary } from './ai-outfits';
import {
  Empty,
  GarmentImage,
  MockLabel,
  OutfitCollage,
  PageHeading,
} from './ui';
// Legacy storage enum only; never used as a mood-mode model condition.
const storageOccasion = '일상·산책';
export function outfitHref(outfit: Outfit) {
  return `/outfits/detail?items=${encodeURIComponent(outfit.itemIds.join(','))}&occasion=${encodeURIComponent(outfit.occasion)}`;
}
export function Outfits() {
 const {cloudUser}=useWardrobe();
 return <OutfitChooser key={cloudUser||'local'}/>;
}
function OutfitChooser() {
  const { state, update, notify, cloudUser, analysisSession } = useWardrobe();
  const params = useSearchParams();
  const saved=readLastOutfit(cloudUser);
  const anchor = params.has('anchor') ? params.get('anchor') || undefined : analysisSession.outfit?.anchor || saved?.entry.anchor;
  // Keep the established DB occasion enum; mood is a separate request preference.
  const occasion = storageOccasion;
  const [moods,setMoods]=useState<string[]>(()=>analysisSession.outfitRequest?.moods||saved?.request.moods||[]);
  const [moodNote,setMoodNote]=useState(()=>analysisSession.outfitRequest?.moodNote||saved?.request.moodNote||'');
  function moodChanged(next:string[],note:string){setMoods(next);setMoodNote(note);analysisSession.outfitRequest={moods:next,moodNote:note};}
  const fixed = state.garments.find((g) => g.id === anchor);
  return (
    <>
      <PageHeading title="오늘, 어떻게 입을까요?" />
      <section className="mood-picker" aria-label="원하는 분위기">
        <h2>어떤 느낌으로 입고 싶으세요?</h2>
        <div className="chips">{outfitMoods.map(m=><button type="button" key={m} className={'chip '+(moods.includes(m)?'selected':'')} aria-pressed={moods.includes(m)} onClick={()=>moodChanged(toggleValue(moods,m),moodNote)}>{m}</button>)}</div>
        <details><summary>원하는 분위기 직접 작성하기</summary><label className="field">원하는 분위기<textarea aria-label="원하는 분위기 직접 작성" value={moodNote} maxLength={500} rows={3} placeholder="너무 꾸민 느낌은 싫고, 깔끔한데 포인트는 조금 있었으면 좋겠어" onChange={e=>moodChanged(moods,e.target.value)}/></label></details>
      </section>
      {anchor && (
        <div className="anchor-strip">
          <Pin size={17} />
          <span>
            {fixed
              ? `${fixed.name} ${fixed.excluded ? '추천 제외 중' : '고정 중'}`
              : '고정한 옷을 찾을 수 없어요'}
          </span>
          <Link href="/outfits?anchor=">고정 해제</Link>
        </div>
      )}
      <AiOutfitEvaluator
        key={cloudUser || 'local'}
        owner={cloudUser}
        analysisSession={analysisSession}
        items={state.garments}
        occasion={occasion}
        moods={moods}
        moodNote={moodNote}
        detailBrowse
        anchor={anchor}
        preferredStyles={state.profile.styles}
        onResults={(outfits) =>
          update((s) => ({
            ...s,
            evaluatedOutfits: outfits.filter(
              (o) => recommendationDecision(o.evaluation!) === 'recommend',
            ),
          }))
        }
        likes={state.likes}
        records={state.records}
        dislikes={state.dislikedOutfits}
        onDislike={(outfit) => {
          if (
            update((s) => ({
              ...s,
              likes: s.likes.filter((id) => id !== outfit.id),
              dislikedOutfits: [
                ...(s.dislikedOutfits || []).filter((o) => feedbackKey(o) !== feedbackKey(outfit)),
                { itemIds: outfit.itemIds, occasion: outfit.occasion },
              ],
            }))
          )
            {notify('이 조합의 좋아요를 해제하고, 추천에서 제외했어요. 컬렉션에서 제외를 취소할 수 있어요.');return true;}
          return false;
        }}
        onLike={(id) => update((s) => ({ ...s, likes: toggleValue(s.likes, id) }))}
      />
    </>
  );
}
export function OutfitDetail() {
  const { state, update, notify } = useWardrobe();
  const router = useRouter();
  const params = useSearchParams();
  const ids = [...new Set((params.get('items') || '').split(',').filter(Boolean))];
  const occasion = params.get('occasion') || '일상·산책';
  const garments = ids.map((id) => state.garments.find((g) => g.id === id));
  if (!ids.length || garments.some((g) => !g))
    return (
      <Empty
        title="코디의 옷을 찾을 수 없어요"
        description="의류가 삭제되었을 수 있어요. 현재 옷장으로 다시 추천받아보세요."
        href="/outfits"
        label="코디 추천으로"
      />
    );
  const outfit: Outfit = {
    id: 'outfit:' + ids.join(':'),
    itemIds: ids,
    occasion,
    title: '내 옷으로 완성하는 오늘',
  };
  const evaluated = state.evaluatedOutfits?.find(
    (o) => o.occasion === occasion && o.itemIds.join(',') === ids.join(','),
  );
  const alternatives=(state.evaluatedOutfits||[]).filter(o=>o.occasion===occasion&&recommendationDecision(o.evaluation!)==='recommend'&&o.itemIds.every(id=>state.garments.some(g=>g.id===id&&!g.excluded)));
  const at=alternatives.findIndex(o=>o.id===(evaluated||outfit).id);
  return (
    <>
      <PageHeading eyebrow="YOUR OUTFIT" title="이 조합, 어떤가요?" back="/outfits" />
      <OutfitResult outfit={evaluated||outfit} items={state.garments} index={Math.max(0,at)} total={at<0?1:alternatives.length} onNext={()=>{if(at>=0&&alternatives.length>1)router.push(outfitHref(alternatives[(at+1)%alternatives.length]));}} onLike={id=>update(s=>({...s,likes:toggleValue(s.likes,id)}))}/>

    </>
  );
}
