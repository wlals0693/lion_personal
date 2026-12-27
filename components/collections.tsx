'use client';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {Pencil} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useWardrobe } from './store';
import { DesignGoalSelect, DesignEvidence } from './design-evidence';
import type { DesignGoal } from '@/lib/purchase-design';
import { useCloudCollections } from './collection-sync';
import {
  collectionKey,
  nextCollectionTitle,
  collectionStorageKey,
  ownedCollectionEligible,
  parseCollections,
  type CollectionEntry,
} from '@/lib/collections';
import { outfitCandidates, outfitOccasions } from '@/lib/outfit-evaluation';
import type { Outfit } from '@/lib/types';
import { localDate } from '@/lib/utils';
import { collectionContextChoices, collectionWearLabel } from '@/lib/collection-context';
import { PageHeading, OutfitCollage, ErrorBox, GarmentImage } from './ui';
const event = 'stylai-collections-changed';
const subscribe = (fn: () => void) => {
  window.addEventListener(event, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(event, fn);
    window.removeEventListener('storage', fn);
  };
};
function useCollections() {
  const { cloudUser, state } = useWardrobe(),
    owner = cloudUser ? 'account:' + cloudUser : 'local',
    key = collectionStorageKey(owner);
  const snapshot = useCallback(() => {
    try {
      return localStorage.getItem(key);
    } catch {
      return 'UNREADABLE';
    }
  }, [key]);
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const parsed = useMemo(() => {
    try {
      return { rows: parseCollections(raw), error: '' };
    } catch {
      return {
        rows: [] as CollectionEntry[],
        error: '컬렉션을 읽지 못했어요. 기존 저장 내용을 덮어쓰지 않았어요.',
      };
    }
  }, [raw]);
  function write(rows: CollectionEntry[]) {
    if (parsed.error) throw Error(parsed.error);
    if (rows.length > 200) throw Error('컬렉션은 최대 200개까지 저장할 수 있어요.');
    try {
      localStorage.setItem(key, JSON.stringify({ version: 1, rows }));
    } catch {
      throw Error('컬렉션을 저장하지 못했어요. 브라우저 저장 공간을 확인해주세요.');
    }
    window.dispatchEvent(new Event(event));
  }
  const cloud = useCloudCollections();
  const rows = cloudUser ? cloud.rows : parsed.rows;
  const importable = parsed.rows.filter(
    (r) =>
      !rows.some((existing) => existing.key === r.key) &&
      ownedCollectionEligible(
        { id: r.key, title: r.title, itemIds: r.itemIds, occasion: r.occasion },
        state.garments,
      ),
  );
  return {
    ...parsed,
    rows,
    error: cloudUser ? cloud.error : parsed.error,
    cloudUser,
    busy: cloudUser ? cloud.busy || !cloud.loaded || cloud.pending : false,
    cloud,
    legacy: cloudUser && !parsed.error ? parsed.rows.length : 0,
    legacyRows: parsed.rows,
    importCount: importable.length,
    importLegacy: async () => {
      if (!cloudUser || parsed.error || !importable.length) return;
      await cloud.sync!.write([...rows, ...importable.map((r) => ({ ...r, unassessed: true }))]);
    },
    items: state.garments,
    save: async (outfit: Outfit) => {
      if (!ownedCollectionEligible(outfit, state.garments))
        throw Error('현재 보유한 유효한 옷으로 만든 코디만 저장할 수 있어요.');
      const id = collectionKey(outfit);
      const next = [
        {
          key: id,
          title: rows.find(r=>r.key===id)?.title || nextCollectionTitle(rows),
          itemIds: [...outfit.itemIds],
          occasion: outfit.occasion,
          createdAt: localDate(),
          unassessed: !outfit.evaluation,
        },
        ...rows.filter((r) => r.key !== id),
      ];
      if (cloudUser) await cloud.sync!.write(next);
      else write(next);
    },
    rename: async (id: string, title: string) => {
      const clean = title.trim();
      if (!clean || clean.length > 100) throw Error('이름을 1~100자로 입력해주세요.');
      if (!rows.some(row => row.key === id)) throw Error('컬렉션을 다시 확인해주세요.');
      const next = rows.map(row => row.key === id ? {...row, title: clean} : row);
      if (cloudUser) await cloud.sync!.write(next);
      else write(next);
    },
    remove: async (id: string) => {
      const next = rows.filter((r) => r.key !== id);
      if (cloudUser) await cloud.sync!.write(next);
      else write(next);
    },
  };
}
export function CollectionButton({ outfit }: { outfit: Outfit }) {
  const store = useCollections(),
    [error, setError] = useState('');
  const existing = store.rows.some((r) => r.key === collectionKey(outfit)),
    eligible = ownedCollectionEligible(outfit, store.items);
  return (
    <>
      <button
        className="button secondary"
        disabled={store.busy || (!existing && !eligible)}
        aria-pressed={existing}
        onClick={async () => {
          try {
            if (existing) await store.remove(collectionKey(outfit));
            else await store.save(outfit);
            setError('');
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        {existing ? '컬렉션에서 해제' : '컬렉션에 저장'}
      </button>
      {(error || store.error) && <p role="alert">{error || store.error}</p>}
    </>
  );
}
export function Collections() {
  const { state, update } = useWardrobe(),
    store = useCollections(),
    params = useSearchParams(),
    anchor = params.get('anchor') || undefined;
  const [today, setToday] = useState(() => localDate());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      setToday(localDate());
      const next = new Date();
      next.setHours(24, 0, 0, 100);
      clearTimeout(timer);
      timer = setTimeout(refresh, next.getTime() - Date.now());
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const fixed = state.garments.find((g) => g.id === anchor && !g.excluded);
  const [occasion, setOccasion] = useState('일상·산책'),
    [showNew, setShowNew] = useState(false),
    [builderError, setBuilderError] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const [editing, setEditing] = useState<string|null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [renaming, setRenaming] = useState(false);
  const renameLock = useRef(false);
  const [designGoal, setDesignGoal] = useState<DesignGoal>('none');
  const [contextOccasion, setContextOccasion] = useState(''),
    [weather, setWeather] = useState('입력 안함'),
    [layer, setLayer] = useState<'any' | 'with' | 'without'>('any'),
    [showChoices, setShowChoices] = useState(false);
  const choiceContext = collectionContextChoices(
    store.rows,
    state,
    contextOccasion,
    layer,
    weather,
    { designGoal },
  );
  const choices = choiceContext.rows;
  const candidates = useMemo(
    () => (anchor && !fixed ? [] : outfitCandidates(state.garments, occasion, anchor, 0, 3)),
    [state.garments, occasion, anchor, fixed],
  );
  const saveLock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const active = state.garments.filter(g => !g.excluded);
  const manualOutfit: Outfit = { id: 'manual', title: nextCollectionTitle(store.rows), itemIds: selected, occasion };
  const alreadySaved = store.rows.some(row => row.key === collectionKey(manualOutfit));
  const canSave = ownedCollectionEligible(manualOutfit, active) && !alreadySaved;

  function selectGarment(id: string) {
    const garment = active.find(g => g.id === id);
    if (!garment) return;
    setSelected(previous => {
      if (previous.includes(id)) return previous.filter(value => value !== id);
      const incompatible = new Set([garment.category]);
      if (garment.category === '원피스') {
        incompatible.add('상의');
        incompatible.add('하의');
      }
      if (garment.category === '상의' || garment.category === '하의') incompatible.add('원피스');
      return [...previous.filter(value => {
        const current = active.find(g => g.id === value);
        return current && !incompatible.has(current.category);
      }), id];
    });
  }

  function openBuilder() {
    setSelected(fixed ? [fixed.id] : []);
    setOccasion('일상·산책');
    setBuilderError('');
    setShowNew(true);
    dialog.current?.showModal();
  }
  function closeBuilder() {
    if (!saveLock.current) dialog.current?.close();
  }
  async function saveManual(retry = false) {
    if (saveLock.current || (!retry && (!canSave || store.busy))) return;
    if (retry && (!store.cloud.sync || store.cloud.busy || !store.cloud.pending)) return;
    saveLock.current = true;
    setSaving(true);
    setBuilderError('');
    try {
      if (retry) await store.cloud.sync!.retry();
      else await store.save(manualOutfit);
      const latest = store.cloud.sync?.snapshot();
      if (!store.cloudUser || (latest && !latest.pending && latest.rows.some(row => row.key === collectionKey(manualOutfit)))) {
        dialog.current?.close();
      }
    } catch (e) {
      setBuilderError((e as Error).message);
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeading title="나의 코디 컬렉션" />
      {store.cloudUser && (store.cloud.busy || !store.cloud.loaded || store.cloud.error || !!store.legacy) && (
        <section aria-label="컬렉션 동기화">
          {store.cloud.busy && <p role="status">{store.cloud.pending ? '컬렉션 저장 중…' : '컬렉션 불러오는 중…'}</p>}
          {!!store.legacy && (
            <p>
              이 계정의 이전 브라우저 컬렉션 {store.legacy}개는 원래 저장 위치에 보존했어요.
              자동으로 서버에 합치지 않아요.
            </p>
          )}
          {!!store.legacy && (
            <details>
              <summary>이 계정의 이전 브라우저 컬렉션 보기</summary>
              <ul>
                {store.legacyRows.map((r) => (
                  <li key={r.key}>
                    {r.title} · {r.occasion}
                  </li>
                ))}
              </ul>
              <p>
                현재 보유한 유효한 조합만 추가하며 서버의 같은 조합은 유지해요. 원본은 남기고 가져온
                조합을 가져올 수 있어요.
              </p>
              <button
                className="button secondary"
                disabled={store.busy || !store.importCount}
                onClick={async () => {
                  try {
                    await store.importLegacy();
                    setError('');
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                이 계정의 브라우저 조합 {store.importCount}개 가져오기
              </button>
            </details>
          )}
          {store.cloud.error && !showNew && (
            <>
              <p role="alert">{store.cloud.error}</p>
              <button
                className="button secondary"
                disabled={store.cloud.busy}
                onClick={() =>
                  void (store.cloud.pending ? store.cloud.sync!.retry() : store.cloud.sync!.load())
                }
              >
                {store.cloud.pending ? '남은 변경 다시 저장' : '컬렉션 다시 불러오기'}
              </button>
              {store.cloud.pending && (
                <button
                  className="button secondary"
                  disabled={store.cloud.busy}
                  onClick={() => void store.cloud.sync!.keepServer()}
                >
                  복구 사본 보관 후 서버 버전 유지
                </button>
              )}
            </>
          )}
        </section>
      )}
      {anchor && (
        <section>
          <h2>{fixed?.name || '고정한 옷을 찾을 수 없어요'}</h2>
          {fixed && (
            <>
              <p>
                구매한 옷과 함께 구성한 코디예요.
              </p>
              <Link href={`/wardrobe/${fixed.id}`}>등록한 옷 보기</Link> ·{' '}
              <Link href={`/outfits?anchor=${encodeURIComponent(fixed.id)}`}>
                이 옷으로 코디 추천
              </Link>
            </>
          )}
        </section>
      )}
      <section className="purchase-section">
        <button ref={createButton} className="button primary" aria-haspopup="dialog" onClick={openBuilder}>코디 만들기</button>
        <dialog ref={dialog} className="collection-dialog" aria-labelledby="collection-builder-title"
          onCancel={event => { if (saveLock.current) event.preventDefault(); }}
          onClose={() => { setShowNew(false); createButton.current?.focus({ preventScroll: true }); }}>
            <div className="collection-dialog-heading">
              <h2 id="collection-builder-title">코디 만들기</h2>
              <button type="button" className="button secondary" disabled={saving} onClick={closeBuilder}>닫기</button>
            </div>
          {showNew && <div className="manual-collection">
          <p>상의·하의·신발 또는 원피스·신발을 고르세요. 아우터는 선택이에요.</p>
          <label className="field">상황
            <select aria-label="컬렉션 상황" value={occasion} onChange={e=>setOccasion(e.target.value)} disabled={saving}>
              {outfitOccasions.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <p role="status">{selected.length ? active.filter(g=>selected.includes(g.id)).map(g=>g.name).join(' · ') : '선택한 옷이 없어요.'}</p>
          {(['상의','하의','원피스','신발','아우터'] as const).map(category => {
            const garments = active.filter(g=>g.category===category);
            const chosen = garments.find(g=>selected.includes(g.id));
            if (!garments.length) return null;
            return <details key={category} open={category==='상의'}>
              <summary>{category}{chosen ? ' · '+chosen.name : ''}</summary>
              <div className="manual-collection-grid" aria-label={category}>
                {garments.map(g=><button type="button" key={g.id} aria-label={g.name} aria-pressed={selected.includes(g.id)} disabled={saving} onClick={()=>selectGarment(g.id)}>
                  <GarmentImage item={g}/><span>{g.name}</span>
                </button>)}
              </div>
            </details>;
          })}
          <button className="button secondary" disabled={!canSave || saving || store.busy} onClick={()=>void saveManual()}>
            {alreadySaved?'이미 저장한 코디':saving?'저장 중…':'선택한 코디 저장'}
          </button>
              {(builderError || store.cloud.error) && <p role="alert">{builderError || store.cloud.error}</p>}
              {store.cloud.pending && store.cloud.error && (
                <button type="button" className="button secondary" disabled={saving || store.cloud.busy}
                  onClick={() => void saveManual(true)}>남은 변경 다시 저장</button>
              )}
            </div>}
        </dialog>
        {!!fixed && (
          <>
            {!candidates.length ? (
              <p role="status">
                현재 옷장으로 완성된 후보를 만들 수 없어요. 상의·하의·신발 또는 원피스·신발과 제외
                상태를 확인해주세요.
              </p>
            ) : (
              <div className="purchase-outfits">
                {candidates.map((o) => (
                  <article key={o.id} data-testid="collection-candidate">
                    <OutfitCollage outfit={o} items={state.garments} />
                    <CollectionButton
                      outfit={{ ...o, title: fixed ? fixed.name + ' 활용 코디' : o.title }}
                    />
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </section>
      <section hidden className="purchase-section" aria-label="컬렉션 조건 선택">
        <h2>오늘 컬렉션에서 고르기</h2>
        <p>
          직접 입력한 조건으로 저장한 코디를 최대 2개 추려요. AI 평가·실시간 날씨 연동이 아니에요.
        </p>
        <label className="field">
          일정 종류
          <select
            aria-label="컬렉션 일정"
            value={contextOccasion}
            onChange={(e) => {
              setContextOccasion(e.target.value);
              setShowChoices(false);
            }}
          >
            <option value="">선택해주세요</option>
            {outfitOccasions.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label className="field">
          직접 입력한 날씨
          <select
            aria-label="컬렉션 날씨"
            value={weather}
            onChange={(e) => {
              setWeather(e.target.value);
              setShowChoices(false);
            }}
          >
            {['입력 안함', '맑음', '비', '더움', '쌀쌀함'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label className="field">
          겉옷 구성
          <select
            aria-label="컬렉션 겉옷"
            value={layer}
            onChange={(e) => {
              setLayer(e.target.value as typeof layer);
              setShowChoices(false);
            }}
          >
            <option value="any">상관없음</option>
            <option value="with">겉옷 포함</option>
            <option value="without">겉옷 없이</option>
          </select>
        </label>
        <p className="caption">
          겉옷 구성이 상관없음이면 쌀쌀함은 겉옷 포함, 더움은 겉옷 없는 조합을 우선해요. 직접 고른
          겉옷 조건이 있으면 그 조건을 먼저 적용해요.
        </p>
        <DesignGoalSelect
          value={designGoal}
          onChange={(goal) => {
            setDesignGoal(goal);
            setShowChoices(false);
          }}
        />
        <p className="caption">
          색 기준은 같은 하의·신발을 고정한 확인 가능한 상의 대안끼리만 적용해요. 미확인 속성이나
          동률이면 추가 우열을 만들지 않아요. 직접 고른 겉옷·날씨 구성 조건을 먼저 지켜요.
        </p>
        <button
          className="button secondary"
          disabled={!contextOccasion}
          onClick={() => setShowChoices(true)}
        >
          조건에 맞는 저장 코디 보기
        </button>
        {showChoices && (
          <>
            <p role="status">
              직접 선택한 일정: {contextOccasion} · 날씨:{' '}
              {weather === '입력 안함' ? '미입력' : weather}. {choiceContext.rule}
              보온·방수·실제 어울림은 평가하지 않았어요.
            </p>
            {designGoal !== 'none' && !choiceContext.designPromotedKeys.length && (
              <p>
                표시된 조합은 색 기준으로 추가 순서를 바꾸지 않았어요. 같은 고정 구성·확인된 색
                정보가 부족하거나 동률이면 우열을 만들지 않아요.
              </p>
            )}
            {choiceContext.missingPreferred && (
              <p role="status">
                이 일정에 {choiceContext.preferred === 'with' ? '겉옷 포함' : '겉옷 없는'} 저장
                조합이 없어요.
                {choices.length
                  ? ' 다른 유효한 저장 조합을 보여줘요.'
                  : ' 조건을 바꾸거나 조합을 저장해주세요.'}{' '}
                옷을 자동으로 추가하지 않아요.
              </p>
            )}
            {!choices.length && (
              <p>
                이 조건에 맞는 저장 코디가 없어요. 일정·겉옷 조건을 바꾸거나 새 조합을 저장해주세요.
              </p>
            )}
            <div className={'purchase-outfits' + (designGoal !== 'none' ? ' design-readable' : '')}>
              {choices.map((r) => (
                <article key={r.key} data-testid="collection-context-choice">
                  <div className="collection-title-row">
                  {editing === r.key ? <form onSubmit={async event => {
                    event.preventDefault();
                    if (renameLock.current || store.busy) return;
                    renameLock.current = true;setRenaming(true);setError('');
                    try { await store.rename(r.key,newTitle);setEditing(null); }
                    catch(e) {setError((e as Error).message);}
                    finally {renameLock.current=false;setRenaming(false);}
                  }}>
                    <input aria-label="컬렉션 이름" autoFocus maxLength={100} value={newTitle} disabled={renaming||store.busy} onChange={e=>setNewTitle(e.target.value)} />
                    <button className="button secondary" disabled={!newTitle.trim()||renaming||store.busy}>저장</button>
                    <button type="button" className="button secondary" disabled={renaming} onClick={()=>setEditing(null)}>취소</button>
                  </form> : <><h3>{r.title}</h3><button className="text-button" disabled={store.busy} aria-label={r.title+' 이름 편집'} onClick={()=>{setEditing(r.key);setNewTitle(r.title);setError('');}}>편집</button></>}
                </div>
                  {choiceContext.movedUpKeys.includes(r.key) && (
                    <p>선택한 겉옷 규칙으로 저장 순서보다 앞에 표시했어요.</p>
                  )}
                  {choiceContext.designPromotedKeys.includes(r.key) && (
                    <>
                      <p>
                        같은 하의·신발을 유지한 상의 대안 중 직접 고른{' '}
                        {designGoal === 'repeat' ? '색 반복' : '흑백 대비'} 기준으로 앞에
                        표시했어요.
                      </p>
                      <DesignEvidence
                        facts={choiceContext.designFacts[r.key] || []}
                        label="선택 순서에 사용한 색 근거"
                      />
                    </>
                  )}
                  <p>{r.occasion}</p>
                  <OutfitCollage outfit={{ id: r.key, ...r }} items={state.garments} />
                  {collectionWearLabel(r.itemIds, state.garments, state.records, today) && (
                    <p>{collectionWearLabel(r.itemIds, state.garments, state.records, today)}</p>
                  )}
                  <Link
                    href={`/outfits/detail?items=${encodeURIComponent(r.itemIds.join(','))}&occasion=${encodeURIComponent(r.occasion)}`}
                  >
                    코디 구성 보기
                  </Link>
                </article>
              ))}
            </div>
          </>
        )}
        <p className="caption">
          최근 7일은 오늘부터 6일 전까지예요. 겉옷만 바뀌어도 다른 조합이며 상의·하의·신발 중 같은
          슬롯 2개 이상이면 유사로 표시해요. 예정·기본 예시 기록은 제외해요.
        </p>
      </section>
      {!!state.dislikedOutfits?.length && (
        <details className="evaluation-method">
          <summary>별로예요로 제외한 조합 ({state.dislikedOutfits.length})</summary>
          <p className="caption">
            같은 상황의 같은 조합만 제외해요. 취소해도 AI 분석은 자동 실행되지 않아요.
          </p>
          {state.dislikedOutfits.map((o) => (
            <div key={JSON.stringify([o.occasion,[...o.itemIds].sort()])}>
              <p>
                {o.occasion} ·{' '}
                {o.itemIds
                  .map((id) => state.garments.find((g) => g.id === id)?.name || '삭제한 옷')
                  .join(' + ')}
              </p>
              <button
                className="text-button"
                onClick={() =>
                  update((s) => ({
                    ...s,
                    dislikedOutfits: (s.dislikedOutfits || []).filter(
                      (v) => JSON.stringify([v.occasion,[...v.itemIds].sort()]) !== JSON.stringify([o.occasion,[...o.itemIds].sort()]),
                    ),
                  }))
                }
              >
                별로예요 취소
              </button>
            </div>
          ))}
        </details>
      )}
      <section className="purchase-section">
        <h2 className="collection-section-title">저장한 컬렉션 <span>{store.rows.length}</span></h2>
        {(store.error || error) && <ErrorBox message={store.error || error} />}
        {!store.rows.length && <p>아직 저장한 코디가 없어요.</p>}
        <div className="purchase-outfits saved-collection-grid">
          {store.rows.map((r) => {
            const o: Outfit = {
              id: r.key,
              itemIds: r.itemIds,
              title: r.title,
              occasion: r.occasion,
            };
            const valid = ownedCollectionEligible(o, state.garments);
            const wearLabel=collectionWearLabel(r.itemIds,state.garments,state.records,today);
            return (
              <article key={r.key} className="saved-collection-card" data-testid="saved-collection">
                {valid && <OutfitCollage outfit={o} items={state.garments} />}
                <div className="collection-card-body">
                <div className="collection-title-row">
                  {editing === r.key ? <form onSubmit={async event => {
                    event.preventDefault();
                    if (renameLock.current || store.busy) return;
                    renameLock.current = true;setRenaming(true);setError('');
                    try { await store.rename(r.key,newTitle);setEditing(null); }
                    catch(e) {setError((e as Error).message);}
                    finally {renameLock.current=false;setRenaming(false);}
                  }}>
                    <input aria-label="컬렉션 이름" autoFocus maxLength={100} value={newTitle} disabled={renaming||store.busy} onChange={e=>setNewTitle(e.target.value)} />
                    <button className="button secondary" disabled={!newTitle.trim()||renaming||store.busy}>저장</button>
                    <button type="button" className="button secondary" disabled={renaming} onClick={()=>setEditing(null)}>취소</button>
                  </form> : <><h3>{r.title}</h3><button className="text-button" disabled={store.busy} aria-label={r.title+' 이름 편집'} onClick={()=>{setEditing(r.key);setNewTitle(r.title);setError('');}}><Pencil size={14} aria-hidden="true"/><span>편집</span></button></>}
                </div>
                <p className="collection-wear-label" aria-hidden={!wearLabel}>{wearLabel||''}</p>

                <div className="collection-card-actions">
                {valid ? (
                  <>
                    <Link className="button secondary"
                      href={`/outfits/detail?items=${encodeURIComponent(r.itemIds.join(','))}&occasion=${encodeURIComponent(r.occasion)}`}
                    >
                      코디 구성 보기
                    </Link>
                  </>
                ) : (
                  <p>옷이 삭제되거나 제외돼 현재 조합을 사용할 수 없어요.</p>
                )}
                <button
                  className="button secondary"
                  disabled={store.busy}
                  onClick={async () => {
                    try {
                      await store.remove(r.key);
                      setError('');
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  컬렉션 해제
                </button></div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
