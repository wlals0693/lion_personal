'use client';
import {readLastOutfit,restoreLastOutfit,saveLastOutfit,saveLastOutfitIndex} from '@/lib/last-outfit';
import {useOutfitWeather} from './shell';
import {OutfitResult} from './outfit-result';
import {composeImageLimit, type ComposeInput} from '@/lib/compose-looks';
import {requestComposition} from '@/lib/compose-client';
import {selectCandidatePool} from '@/lib/candidate-selection';
import {addContextChoice,contextChoiceKey,readContextChoices,type ContextChoice} from '@/lib/context-choice';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Garment, Outfit, OutfitEvaluation, WearRecord } from '@/lib/types';
import {
  withoutDisliked,
  recordedActivity,
} from '@/lib/personalization';
import {
  outfitOccasions,
  recommendationDecision,
} from '@/lib/outfit-evaluation';
import { ErrorBox, OutfitCollage, GarmentImage } from './ui';
import type { AnalysisSession } from '@/lib/analysis-session';
import { outfitInputKey, type EvaluatedSnapshot } from '@/lib/outfit-recovery';
import { OutfitRequestError } from '@/lib/outfit-request-error';
import { evaluationForDisplay } from '@/lib/explanation-policy';
import { closetReadiness } from '@/lib/closet-readiness';

export function EvaluationSummary({ value: rawValue }: { value: OutfitEvaluation }) {
  const value = evaluationForDisplay(rawValue);
  return (
    <div className="evaluation-summary" data-testid="outfit-evaluation">
      <ul className="recommendation-reasons">
        {value.reasons.map((reason, i) => (
          <li key={i}>{reason.observation}</li>
        ))}
      </ul>
      <details className="reason-details">
        <summary>
          {value.reasons.some((r) => r.sources?.length) ? '판단에 사용한 자료' : '분석 정보와 한계'}
        </summary>
        <p>{value.contextReason}</p>
        {value.observations && (
          <ul>
            {value.observations.map((f) => (
              <li key={f.id}>관찰 · {f.fact}</li>
            ))}
          </ul>
        )}
        {value.reasons.map((reason, i) => (
          <div key={i}>
            {reason.evidence && <p>관찰 · {reason.evidence}</p>}
            {reason.principle && <p>{reason.principle}</p>}
            {reason.sources?.map((source) => (
              <p key={source.id}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
                <small> · {source.locator}</small>
              </p>
            ))}
          </div>
        ))}
        <p>자료는 일반 원칙이며, 개별 코디에 적용한 설명은 AI의 해석이에요.</p>
        <ul>
          {value.limitations.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
export function AiOutfitEvaluator({
  items,
  occasion,
  anchor,
  onEvaluated,
  demo = false,
  likes = [],
  onLike,
  onResults,
  records = [],
  preferredStyles = [],
  dislikes = [],
  onDislike,
  analysisSession,
  owner=null,
  moods = [], moodNote = '', detailBrowse = false,
}: {
  items: Garment[];
  moods?:string[]; moodNote?:string; detailBrowse?:boolean;
  occasion: string;
  anchor?: string;
  onEvaluated?: (value: boolean) => void;
  demo?: boolean;
  likes?: string[];
  onLike?: (id: string) => void;
  onResults?: (outfits: Outfit[]) => void;
  preferredStyles?: string[];
  records?: WearRecord[];
  dislikes?: { itemIds: string[]; occasion: string }[];
  onDislike?: (outfit: Outfit) => boolean | void;
  analysisSession?: AnalysisSession;
  owner?:string|null;
}) {
  const [savedPacket]=useState(()=>readLastOutfit(owner));
  const restored = analysisSession?.outfit;
  const [candidateOffset, setCandidateOffset] = useState(() => restored && restored.occasion === occasion && restored.anchor === anchor ? restored.offset : savedPacket?.entry.occasion===occasion && savedPacket?.entry.anchor===anchor ? savedPacket.entry.offset : 0);
  const [choiceState,setChoiceState]=useState<{owner:string|null;rows:ContextChoice[]}>({owner,rows:[]});
  const choices=choiceState.owner===owner?choiceState.rows:[];
  const setChoices=(rows:ContextChoice[])=>setChoiceState({owner,rows});
  const [choiceUndo,setChoiceUndo]=useState<ContextChoice[]|null>(null);
  const [choiceNotice,setChoiceNotice]=useState('');
  const [feedback,setFeedback]=useState<{outfit:Outfit;index:number;slot?:string}|null>(null);
  const feedbackPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    feedbackPanel.current?.focus();
  }, [feedback?.outfit.id, feedback?.slot]);
  const feedbackCount=useRef(0);
  useEffect(()=>{setChoices(readContextChoices(localStorage,owner));setFeedback(null);setChoiceUndo(null);},[owner]);
  const currentWeather = useOutfitWeather();
  const weather = currentWeather.weather ? {...currentWeather.weather, region:currentWeather.region} : null;
  // Ambient weather updates do not invalidate an already paid, completed result.
  // Every explicit new request still uses the latest weather above.
  const regionKey = currentWeather.region;
  const moodKey = moods.length||moodNote.trim()?JSON.stringify({moods:[...moods].sort(),moodNote:moodNote.trim()}):'';
  const selection=useMemo(()=>selectCandidatePool(items,occasion,anchor,candidateOffset,36,{styles:preferredStyles,choices,likes,records,dislikes}),[items,occasion,anchor,candidateOffset,preferredStyles,choices,likes,records,dislikes]);
  const pool=selection.candidates;
  const candidates=withoutDisliked(pool,dislikes);
  function saveChoices(next:ContextChoice[]){try{localStorage.setItem(contextChoiceKey(owner),JSON.stringify(next));setChoiceUndo(choices);setChoices(next);return true;}catch{setChoiceNotice('이 브라우저에 선택을 저장하지 못했어요.');return false;}}
  const changeable=(outfit:Outfit)=>outfit.itemIds.filter(id=>id!==anchor&&items.some(g=>g.id!==id&&!g.excluded&&g.category===items.find(v=>v.id===id)?.category&&!outfit.itemIds.includes(g.id)&&!dislikes.some(d=>d.occasion===occasion&&JSON.stringify([...d.itemIds].sort())===JSON.stringify(outfit.itemIds.map(x=>x===id?g.id:x).sort()))));
  function dislike(outfit: Outfit, comparisonSlot?: string) {
    if (onDislike?.(outfit) === false) return;
 setChoiceNotice('');
    feedbackCount.current++;
    const slots = changeable(outfit);
    const index = recommended.findIndex(row => row.id === outfit.id);
    setFeedback(index >= 0 && slots.length && (comparisonSlot || feedbackCount.current % 3 === 1) ? {
      outfit, index, slot: comparisonSlot && slots.includes(comparisonSlot) ? comparisonSlot : slots.length === 1 ? slots[0] : undefined,
    } : null);
  }
  function chooseReplacement(toId:string){if(!feedback?.slot)return;const from=items.find(g=>g.id===feedback.slot);if(!from)return;const row:ContextChoice={occasion,fixedIds:feedback.outfit.itemIds.filter(id=>id!==from.id),fromId:from.id,toId,category:from.category};const next=addContextChoice(choices,row,items);if(next===choices)return;if(saveChoices(next)){setFeedback(null);setChoiceNotice('다음 추천에 참고할 선택을 저장했어요.');}}
  const readiness = closetReadiness(items, anchor);
  const inputKey = useMemo(() => outfitInputKey(items, occasion, anchor, candidateOffset, preferredStyles) + regionKey + moodKey, [items, occasion, anchor, candidateOffset, preferredStyles, regionKey, moodKey]);
  const [snapshot, setRanked] = useState<EvaluatedSnapshot | null>(() => restored?.snapshot.key === inputKey ? restored.snapshot : null);
  const evaluated = snapshot?.key === inputKey ? snapshot.outfits : [];
  useEffect(()=>{
    let active=true;
    if(!restored && savedPacket)void restoreLastOutfit(savedPacket,inputKey,items).then(entry=>{
      if(!active||!entry||controller.current)return;
      if(analysisSession){analysisSession.outfit=entry;analysisSession.outfitRequest=savedPacket.request;}
      setRanked(entry.snapshot);setCoverage(entry.coverage);setSeconds(entry.seconds);setActiveIndex(entry.activeIndex||0);
    });
    return ()=>{active=false;};
  },[inputKey]);

  const eligibleAiOrder = withoutDisliked(evaluated, dislikes).filter(
    (o) => recommendationDecision(o.evaluation!) === 'recommend',
  );
  const ranked = eligibleAiOrder;
  const [coverage,setCoverage]=useState(() => snapshot ? restored?.coverage ?? '' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState<number | null>(() => snapshot ? restored?.seconds ?? null : null);
  useEffect(() => {
    if (restored?.snapshot.key === inputKey) {
      setRanked(restored.snapshot);
      setCoverage(restored.coverage);
      setSeconds(restored.seconds);
    }
  }, [inputKey, restored]);
  const recommended = withoutDisliked(ranked, dislikes).filter(
    (o) => recommendationDecision(o.evaluation!) === 'recommend',
  );
  const activeFeedback = choiceState.owner === owner ? feedback : null;
  const visibleLooks = recommended.filter(outfit => outfit.id !== activeFeedback?.outfit.id);
  if (activeFeedback) visibleLooks.splice(activeFeedback.index, 0, activeFeedback.outfit);
  const [activeIndex,setActiveIndex]=useState(()=>restored?.activeIndex||0);
  const position=Math.min(activeIndex,Math.max(0,visibleLooks.length-1));
  const displayedLooks=detailBrowse?visibleLooks.slice(position,position+1):visibleLooks;
  function nextLook(){const next=(position+1)%Math.max(1,visibleLooks.length);setActiveIndex(next);if(analysisSession?.outfit)analysisSession.outfit.activeIndex=next;saveLastOutfitIndex(owner,next);}
  useEffect(()=>{setActiveIndex(restored?.snapshot.key===inputKey?restored.activeIndex||0:0);},[inputKey]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    controller.current?.abort();
    setFeedback(null);
    setError('');
    setBusy(false);
    onEvaluated?.(false);
    return () => {
      controller.current?.abort();
      };
  // Only meaningful input identity changes cancel work; refreshed URL objects do not.
  }, [inputKey]);
  const wardrobeKey = useMemo(()=>outfitInputKey(items, occasion, anchor, 0, []),[items,occasion,anchor]);
  const previousInputs = useRef(wardrobeKey);
  useEffect(() => {
    if (previousInputs.current !== wardrobeKey) setCandidateOffset(0);
    previousInputs.current = wardrobeKey;
  }, [wardrobeKey]);
  async function evaluate() {
    if (busy || readiness) return;
    const current = new AbortController();
    controller.current?.abort();
    controller.current = current;
    setBusy(true);
    setError('');
    onEvaluated?.(snapshot?.key === inputKey);
    const start = performance.now();
    try {
      const activity: NonNullable<ComposeInput['activity']> = [];
      if (!demo) {
        const ids = new Set(items.filter(g=>!g.excluded).map(g=>g.id));
        const exact = new Map<string, typeof activity[number]>();
        function signal(parts: string[]) {
          if (parts.length < 2 || parts.length > 4 || !parts.every(id=>ids.has(id))) return;
          const key = JSON.stringify([...parts].sort());
          const value = exact.get(key) ?? {ids: parts, liked: false, wornDays: 0};
          exact.set(key,value);
          return value;
        }
        for (const record of recordedActivity(records)) {
          const row = signal(record.itemIds);
          if (row) row.wornDays = Math.min(2,row.wornDays+1);
        }
        for (const like of likes) {
          if (!like.startsWith('outfit:')) continue;
          const row = signal(like.slice(7).split(':'));
          if (row) row.liked = true;
        }
        for (const choice of choices) if (choice.occasion === occasion) {
          const row = signal([...choice.fixedIds,choice.toId]);
          if (row) row.contextual = true;
        }
        activity.push(...exact.values());
      }
      const result = await requestComposition({
        items, occasion, anchor, styles: preferredStyles, offset: candidateOffset, weather, moods, moodNote,
        dislikes: dislikes.filter(d=>d.occasion===occasion).map(d=>d.itemIds), activity,
      }, current.signal);
      if (current.signal.aborted) return;
      const note = [result.sent < result.total ? `카테고리별로 나눠 전체 ${result.total}벌 중 ${result.sent}벌을 비교했어요.` : '', result.partial ? '사진 근거를 확인한 코디만 표시했어요.' : ''].filter(Boolean).join(' ');
      setCoverage(note);
      setFeedback(null);
      const next = { key: inputKey, outfits: result.outfits };
      const elapsed = (performance.now() - start) / 1000;
      const entry={ snapshot: next, occasion, anchor, offset: candidateOffset, coverage: note, seconds: elapsed,activeIndex:0 };
      if (analysisSession) analysisSession.outfit = entry;
      void saveLastOutfit(owner,entry,{moods:[...moods],moodNote},()=>!current.signal.aborted);
      setRanked(next);
      setActiveIndex(0);
      onResults?.(result.outfits);

      setSeconds(elapsed);
      onEvaluated?.(true);
    } catch (e) {
      if (!current.signal.aborted)
        setError(
          e instanceof Error ? e.message : new OutfitRequestError('invalid').message,
        );
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="ai-recommendation" aria-label="실제 AI 코디 평가">
      <div className="ai-intro">
        <button
          className="button primary"
          disabled={busy || !!readiness}
          onClick={() => void evaluate()}
        >
          {busy
            ? '조합을 비교하고 있어요…'
            : snapshot?.key === inputKey
              ? '다시 추천받기'
              : 'AI로 코디 추천받기'}
        </button>
        {items.filter(g=>!g.excluded).length>composeImageLimit&&<button className="button secondary" disabled={busy} onClick={()=>setCandidateOffset(offset=>offset+1)}>비교할 옷 범위 바꾸기</button>}
        {readiness && (
          <div role="status" data-testid="closet-readiness">
            <p>
              {readiness.message}
            </p>
            {readiness && (
              <Link className="text-button" href={readiness.href}>
                {readiness.action}
              </Link>
            )}
          </div>
        )}
      </div>
      {snapshot?.key===inputKey&&!ranked.length&&!activeFeedback&&!busy&&!error&&<p role="status">사진 근거가 충분한 조합을 찾지 못했어요.</p>}
      {busy && (
        <p role="status" className="state-box">
          옷의 조합과 외출 상황을 확인하고 있어요.
        </p>
      )}
      {error && <ErrorBox message={error} retry={() => void evaluate()} />}
      {(busy || error) && ranked.length > 0 && (
        <p role="status" data-testid="previous-evaluation">
          이전 분석 결과예요.{' '}
          {busy ? '새 분석을 기다리는 동안 참고해주세요.' : '이번 분석은 완료하지 못했어요.'}
        </p>
      )}
      {ranked.length > 0 && (
        <>
          <p role="status" data-testid="outfit-timing" data-seconds={seconds}>
            {busy || error ? '이전 분석의 조합' : '함께 입을 만한 조합'} {recommended.length}개
          </p>
        </>
      )}
      {(visibleLooks.length > 0 || demo) && (
        <div className={detailBrowse?"outfit-browser":"single-look"}>
          {displayedLooks.map((outfit) => {
            if (activeFeedback?.outfit.id === outfit.id) {
              const slot = activeFeedback.slot;
              const selected = items.find(item => item.id === slot);
              const options = selected ? items.filter(item =>
                !item.excluded && item.category === selected.category && !outfit.itemIds.includes(item.id) &&
                !dislikes.some(d => d.occasion === occasion && JSON.stringify([...d.itemIds].sort()) ===
                  JSON.stringify(outfit.itemIds.map(id => id === slot ? item.id : id).sort())),
              ) : items.filter(item => changeable(outfit).includes(item.id));
              return (
                <section key={outfit.id} ref={feedbackPanel} tabIndex={-1} aria-labelledby="outfit-feedback-heading"
                  data-testid="outfit-feedback" className="state-box context-choice">
                  <h3 id="outfit-feedback-heading">{selected ? "어떤 옷으로 바꾸면 좋을까요?" : "어떤 옷을 바꾸면 좋을까요?"}</h3>
                  <div className="context-choice-options">
                    {options.map(item => <button key={item.id} className="button secondary"
                      aria-label={(selected ? "대체 선택: " : "바꿀 옷: ") + item.name}
                      onClick={() => selected ? chooseReplacement(item.id) : setFeedback({...activeFeedback, slot:item.id})}>
                      <GarmentImage item={item} />{item.name}
                    </button>)}
                  </div>
                  <button className="text-button" onClick={() => setFeedback(null)}>건너뛰기</button>
                </section>
              );
            }
            if(detailBrowse)return <OutfitResult key="current-look" outfit={outfit} items={items} index={position} total={visibleLooks.length} onNext={nextLook} onLike={onLike} onDislike={onDislike?()=>dislike(outfit):undefined}/>;
            const evaluation = outfit.evaluation && evaluationForDisplay(outfit.evaluation);
            return (
            <article
              className="outfit-card"
              key={outfit.id}
              data-testid="ai-outfit-card"
              data-item-ids={outfit.itemIds.join(',')}
            >
              <OutfitCollage outfit={outfit} items={items} />
              <div className="outfit-card-copy">
                <p className="eyebrow">
                  {outfit.evaluation ? `${outfit.evaluation.selectionRank}순위 코디` : '후보'}
                </p>
                <h3>
                  {outfit.itemIds.map((id) => items.find((g) => g.id === id)?.name).join(' + ')}
                </h3>
                {evaluation && <>
                  <div className="outfit-explanation">
                    <p><strong>선정 이유</strong> {evaluation.reasons[0]?.observation}</p>
                    <p><strong>이 코디의 장점</strong> {evaluation.contextReason}</p>
                  </div>
                </>}
                {!demo && (
                  <Link
                    className="text-button"
                    href={`/outfits/detail?items=${encodeURIComponent(outfit.itemIds.join(','))}&occasion=${encodeURIComponent(occasion)}`}
                  >
                    코디 자세히 보기
                  </Link>
                )}
                {onLike && (
                  <button
                    className="button secondary"
                    aria-pressed={likes.includes(outfit.id)}
                    onClick={() => onLike(outfit.id)}
                  >
                    {likes.includes(outfit.id) ? '좋아요 해제' : '코디 좋아요'}
                  </button>
                )}
                {onDislike && (
                  <button className="text-button" onClick={() => dislike(outfit)}>
                    이 조합은 별로예요
                  </button>
                )}
              </div>
            </article>
          );})}
        </div>
      )}
      {ranked.length > 0 &&
        !ranked.some((o) => recommendationDecision(o.evaluation!) === 'recommend') && (
          <div className="quiet-empty">
            <h3>이번 후보에서는 확신 있게 제안할 조합이 없어요.</h3>
            <p>다른 후보를 만들거나 외출 상황을 바꿔보세요.</p>
          </div>
        )}
      {choiceNotice&&<p role="status">{choiceNotice}</p>}
      {coverage&&snapshot?.key===inputKey&&<p className="caption">{coverage}</p>}
      <details className="evaluation-method">
        <summary>분석 정보</summary>
        {!!choices.length && <p>저장한 코디 취향 {choices.length}개 · 이 브라우저 <button className="text-button" onClick={() => saveChoices([])}>코디 취향 지우기</button></p>}
        {choiceUndo&&choiceState.owner===owner&&<button className="text-button" onClick={()=>{try{localStorage.setItem(contextChoiceKey(owner),JSON.stringify(choiceUndo));setChoices(choiceUndo);setChoiceUndo(null);setChoiceNotice('맥락 선택을 되돌렸어요.');}catch{setChoiceNotice('되돌리지 못했어요.');}}}>마지막 선택 되돌리기</button>}
        <p>같은 조합의 좋아요, 실제 착용, 이 상황에서 직접 고른 대체 옷을 추천에 참고해요.</p>
        {seconds !== null && (
          <p>
            추천 {recommended.length}개 · 전체 응답 {seconds.toFixed(1)}초
          </p>
        )}
        <p>
          색상·패턴·질감·형태의 관계와 전체 조화를 관찰합니다. 같은 색 또는 같은 스타일이라고 무조건
          높게 평가하지 않습니다. 확인된 날씨와 요청한 분위기를 함께 참고하며, 소재의 보온성·방수성은 추측하지 않습니다.
        </p>
        <p>
          <a
            href="https://www.ecva.net/papers/eccv_2018/papers_ECCV/html/Mariya_Vasileva_Learning_Type-Aware_Embeddings_ECCV_2018_paper.php"
            target="_blank"
            rel="noreferrer"
          >
            ECCV 2018 · 유사성과 호환성 구분
          </a>{' '}
          ·{' '}
          <a
            href="https://openaccess.thecvf.com/content/WACV2023/papers/Sarkar_OutfitTransformer_Learning_Outfit_Representations_for_Fashion_Recommendation_WACV_2023_paper.pdf"
            target="_blank"
            rel="noreferrer"
          >
            WACV 2023 · 코디 전체 평가
          </a>
        </p>
        <p>
          이 연구를 참고해 설계한 초기 VLM 평가이며, 논문의 모델을 재현하거나 동일한 성능을 검증한
          것은 아닙니다.
        </p>
      </details>
    </section>
  );
}
