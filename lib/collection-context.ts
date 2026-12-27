import {
  rankDesignVariants,
  designAssessment,
  goalFacts,
  type DesignGoal,
} from './purchase-design';
import type { CollectionEntry } from './collections';
import { ownedCollectionEligible } from './collections';
import { recordedActivity, feedbackKey } from './personalization';
import type { Garment, Outfit, WardrobeState, WearRecord } from './types';
const same = (a: readonly string[], b: readonly string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function day(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const stamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value
    ? stamp / 86400000
    : null;
}
/** Caller must pass only the current account's records. No recency-based ranking. */
export function collectionWearLabel(
  itemIds: string[],
  items: Garment[],
  records: WearRecord[],
  today: string,
): string | null {
  const now = day(today);
  if (now === null) return null;
  const recent = recordedActivity(records, 'real').filter((r) => {
    const d = day(r.date);
    return d !== null && now - d >= 0 && now - d <= 6;
  });
  if (recent.some((r) => now - day(r.date)! === 1 && same(r.itemIds, itemIds))) return '어제 입음';
  const core = items.filter(
    (g) => itemIds.includes(g.id) && ['상의', '하의', '신발'].includes(g.category),
  );
  if (
    recent.some(
      (r) =>
        !same(r.itemIds, itemIds) &&
        new Set(core.filter((g) => r.itemIds.includes(g.id)).map((g) => g.category)).size >= 2,
    )
  )
    return '최근 7일 입은 코디와 유사';
  return null;
}
export function collectionContextChoices(
  rows: CollectionEntry[],
  state: WardrobeState,
  occasion: string,
  layer: 'any' | 'with' | 'without',
  weather = '입력 안함',
  options: { designGoal?: DesignGoal; principles?: readonly string[] } = {},
) {
  const preferred =
    layer === 'any'
      ? ['쌀쌀함', '추움'].includes(weather)
        ? 'with'
        : weather === '더움'
          ? 'without'
          : null
      : null;
  const rule =
    layer !== 'any'
      ? `직접 고른 ${layer === 'with' ? '겉옷 포함' : '겉옷 없이'} 조건을 날씨 규칙보다 우선해요.`
      : preferred === 'with'
        ? '쌀쌀함을 선택해 겉옷 포함 조합을 먼저 보여줘요.'
        : preferred === 'without'
          ? '더움을 선택해 겉옷 없는 조합을 먼저 보여줘요.'
          : weather === '입력 안함'
            ? '날씨 미입력: 저장 순서를 유지해요.'
            : '맑음·비만으로 의류의 적합성을 판단하지 않아 저장 순서를 유지해요.';
  const hasLayer = (r: CollectionEntry) =>
    r.itemIds.some((id) => state.garments.some((g) => g.id === id && g.category === '아우터'));
  const eligible = !occasion
    ? []
    : rows.filter((r) => {
        const outfit: Outfit = { id: r.key, ...r };
        const layered = hasLayer(r);
        return (
          r.occasion === occasion &&
          ownedCollectionEligible(outfit, state.garments) &&
          (layer === 'any' || (layer === 'with' ? layered : !layered)) &&
          !(state.dislikedOutfits || []).some((d) => feedbackKey(d) === feedbackKey(r)) &&
          !(state.evaluatedOutfits || []).some(
            (o) =>
              feedbackKey(o) === feedbackKey(r) &&
              o.evaluation &&
              (o.evaluation.decision !== 'recommend' || o.evaluation.context !== 'suitable'),
          )
        );
      });
  const matches = (r: CollectionEntry) => (preferred === 'with' ? hasLayer(r) : !hasLayer(r));
  const ordered = preferred
    ? [...eligible.filter(matches), ...eligible.filter((r) => !matches(r))]
    : eligible;
  const goal = options.designGoal || 'none';
  // Explicit layer/weather preference remains primary; only compare variants within each bucket.
  const first = preferred ? ordered.filter(matches) : ordered,
    second = preferred ? ordered.filter((r) => !matches(r)) : [];
  const rankedFirst = rankDesignVariants(first, state.garments, goal, options.principles),
    rankedSecond = rankDesignVariants(second, state.garments, goal, options.principles);
  const selected = [...rankedFirst.rows, ...rankedSecond.rows].slice(0, 2);
  const weatherMoved = new Set(
    ordered
      .filter((r, index) => eligible.findIndex((o) => o.key === r.key) > index)
      .map((r) => r.key),
  );
  const designPromoted = new Set(
    [...rankedFirst.promoted, ...rankedSecond.promoted].map((r) => r.key),
  );
  return {
    rows: selected,
    rule,
    preferred,
    missingPreferred: !!preferred && !eligible.some(matches),
    movedUpKeys: selected.filter((r) => weatherMoved.has(r.key)).map((r) => r.key),
    designPromotedKeys: selected.filter((r) => designPromoted.has(r.key)).map((r) => r.key),
    designFacts: Object.fromEntries(
      selected
        .filter((r) => designPromoted.has(r.key))
        .map((r) => [
          r.key,
          goalFacts(
            designAssessment({ itemIds: r.itemIds }, state.garments, options.principles),
            goal,
          ),
        ]),
    ),
  };
}
export function collectionChoices(
  rows: CollectionEntry[],
  state: WardrobeState,
  occasion: string,
  layer: 'any' | 'with' | 'without',
  weather = '입력 안함',
) {
  return collectionContextChoices(rows, state, occasion, layer, weather).rows;
}
