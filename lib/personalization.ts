import type { Outfit, WearRecord } from './types';

// Exact combinations only. A worn outfit is not a vote for every item in it.
const combination = (itemIds: readonly string[]) => JSON.stringify([...itemIds].sort());
export type ActivityMode = 'real' | 'demo';
// The seed factory reserves this prefix; local imports/cloud snapshots preserve IDs.
// Never infer provenance from an outfit ID, sample garment, date or a person's note.
export function activityRecords(
  records: readonly WearRecord[],
  mode: ActivityMode = 'real',
): WearRecord[] {
  return records.filter((r) => mode === 'demo' || !r.id?.startsWith('sample-record-'));
}
export function recordedActivity(
  records: readonly WearRecord[],
  mode: ActivityMode = 'real',
): WearRecord[] {
  const days = new Map<string, WearRecord>();
  for (const r of activityRecords(records, mode)) {
    if (r.status !== 'recorded' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const key = JSON.stringify([combination(r.itemIds), r.date]);
    if (!days.has(key)) days.set(key, r);
  }
  return [...days.values()];
}

export function feedbackKey(outfit: { itemIds: readonly string[]; occasion: string }): string {
  return JSON.stringify([outfit.occasion, [...outfit.itemIds].sort()]);
}
export function withoutDisliked<T extends { itemIds: string[]; occasion: string }>(
  outfits: readonly T[],
  dislikes: readonly { itemIds: string[]; occasion: string }[] = [],
): T[] {
  const blocked = new Set(dislikes.map(feedbackKey));
  return outfits.filter((o) => !blocked.has(feedbackKey(o)));
}

export function prioritizeOutfits(
  outfits: readonly Outfit[],
  likes: readonly string[],
  records: readonly WearRecord[],
  dislikes: readonly { itemIds: string[]; occasion: string }[] = [],
  mode: ActivityMode = 'real',
): Outfit[] {
  return withoutDisliked(outfits, dislikes)
    .map((outfit, index) => ({
      outfit,
      index,
      score: personalizationScore(outfit, likes, records, mode).total,
      tier:
        outfit.evaluation?.decision === 'reject'
          ? 2
          : outfit.evaluation?.decision === 'hold' ||
              (outfit.evaluation && outfit.evaluation.context !== 'suitable')
            ? 1
            : 0,
    }))
    .sort((a, b) => a.tier - b.tier || b.score - a.score || a.index - b.index)
    .map((v) => v.outfit);
}

// Product policy, not learned weights or a probability of compatibility.
export function personalizationScore(
  outfit: Outfit,
  likes: readonly string[],
  records: readonly WearRecord[],
  mode: ActivityMode = 'real',
) {
  const liked = new Set(likes);
  const woreOn = new Map<string, Set<string>>();
  for (const record of recordedActivity(records, mode)) {
    const key = combination(record.itemIds);
    const dates = woreOn.get(key) ?? new Set<string>();
    dates.add(record.date);
    woreOn.set(key, dates);
  }
  const days = woreOn.get(combination(outfit.itemIds))?.size ?? 0;
  const wear = (Math.min(2, days) / 2) * 60;
  const like = liked.has(outfit.id) ? 40 : 0;
  return { wear, like, total: wear + like, days: Math.min(2, days) };
}

// Explain an observed promotion against the valid AI baseline, never an aesthetic
// judgement. Caller supplies only currently eligible model-approved outfits.
export function personalizationPromotion(
  outfit: Outfit,
  eligibleAiOrder: readonly Outfit[],
  displayedOrder: readonly Outfit[],
  likes: readonly string[],
  records: readonly WearRecord[],
): string | null {
  const ranks = eligibleAiOrder.map((o) => o.evaluation?.selectionRank);
  if (
    eligibleAiOrder.length < 2 ||
    eligibleAiOrder.some(
      (o) =>
        o.evaluation?.protocol !== 'outfit-v4-compare' ||
        o.evaluation.decision !== 'recommend' ||
        o.evaluation.context !== 'suitable',
    ) ||
    ranks.some((r) => !Number.isInteger(r) || Number(r) < 1 || Number(r) > 2) ||
    new Set(ranks).size !== ranks.length
  )
    return null;
  const baseline = [...eligibleAiOrder].sort(
    (a, b) => a.evaluation!.selectionRank! - b.evaluation!.selectionRank!,
  );
  const before = baseline.findIndex((o) => o.id === outfit.id);
  const after = displayedOrder.findIndex((o) => o.id === outfit.id);
  if (before < 0 || after < 0 || after >= before) return null;
  // Known built-in examples are not a person's saved actual wear history.
  const savedRecords = activityRecords(records).filter((r) => !!r.id?.trim());
  const score = personalizationScore(outfit, likes, savedRecords);
  const counterfactual = prioritizeOutfits(baseline, likes, records);
  if (
    counterfactual.findIndex((o) => o.id === outfit.id) !== after ||
    !score.total ||
    score.total !== personalizationScore(outfit, likes, records).total
  )
    return null;
  const activity =
    score.wear && score.like
      ? '실제로 입은 기록과 좋아요'
      : score.wear
        ? '실제로 입은 기록'
        : '좋아요';
  return `이 조합의 ${activity}를 반영해 AI 추천 순서보다 앞에 보여드려요.`;
}
