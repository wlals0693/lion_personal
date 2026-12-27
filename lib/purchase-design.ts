// Narrow offline application of reviewed education principles, not aesthetic/purchase scores.
import { designGuide } from './design-grounding';
import { colors, type Garment, type Outfit } from './types';
export type DesignGoal = 'none' | 'repeat' | 'contrast';
export type DesignFact = {
  kind: 'rhythm' | 'emphasis';
  itemIds: string[];
  observation: string;
  principle: string;
  source: { id: string; title: string; url: string; locator: string };
};
export const defaultPurchasePrinciples = ['usu-rhythm', 'fit-emphasis'] as const;
function citation(id: string, enabled: readonly string[]) {
  if (!enabled.includes(id)) return null;
  const p = designGuide().reviewedPrinciples.find((p) => p.id === id);
  if (!p || !['fit-design', 'usu-design'].includes(p.sourceId)) return null;
  return {
    id: p.id,
    title: p.sourceId === 'fit-design' ? 'The Museum at FIT' : 'USU Extension',
    url: p.url,
    locator: p.id === 'usu-rhythm' ? 'Rhythm, third paragraph: Repetition definition' : p.locator,
    principle: p.paraphrase,
  };
}
export function designAssessment(
  outfit: Pick<Outfit, 'itemIds'>,
  items: Garment[],
  enabled: readonly string[] = defaultPurchasePrinciples,
) {
  const parts = outfit.itemIds.map((id) => items.find((g) => g.id === id && !g.excluded));
  const top = parts.find((g) => g?.category === '상의'),
    bottom = parts.find((g) => g?.category === '하의'),
    shoe = parts.find((g) => g?.category === '신발');
  const complete =
    parts.length === 3 &&
    new Set(outfit.itemIds).size === 3 &&
    !!top &&
    !!bottom &&
    !!shoe &&
    parts.every(
      (g) =>
        g?.reviewed === true &&
        colors.includes(g.color) &&
        !['멀티컬러', '잘 모르겠어요'].includes(g.color),
    );
  const facts: DesignFact[] = [];
  if (!complete)
    return {
      complete: false,
      facts,
      base: null as string | null,
      repeat: null as boolean | null,
      contrast: null as boolean | null,
    };
  const partners = [bottom!, shoe!],
    rhythm = citation('usu-rhythm', enabled),
    emphasis = citation('fit-emphasis', enabled),
    repeated = partners.find((g) => g.color === top!.color),
    contrasting = partners.find((g) => [top!.color, g.color].sort().join('|') === '블랙|화이트');
  if (repeated && rhythm)
    facts.push({
      kind: 'rhythm',
      itemIds: [top!.id, repeated.id],
      observation: `확인한 주색상 범주: 상의 ${top!.color} / ${repeated.category} ${repeated.color}. 두 부위에 같은 색 범주가 반복돼요.`,
      principle: rhythm.principle,
      source: rhythm,
    });
  if (contrasting && emphasis)
    facts.push({
      kind: 'emphasis',
      itemIds: [top!.id, contrasting.id],
      observation: `확인한 주색상 범주: 상의 ${top!.color} / ${contrasting.category} ${contrasting.color}. 이 두 부위에 흑백 대비가 있어요.`,
      principle: emphasis.principle,
      source: emphasis,
    });
  return {
    complete: true,
    facts,
    base: JSON.stringify([bottom!.id, shoe!.id]),
    repeat: rhythm ? !!repeated : null,
    contrast: emphasis
      ? contrasting
        ? true
        : parts.every((g) => ['블랙', '화이트'].includes(g!.color))
          ? false
          : null
      : null,
  };
}
export function goalMatch(a: ReturnType<typeof designAssessment>, goal: DesignGoal) {
  return goal === 'repeat' ? a.repeat : goal === 'contrast' ? a.contrast : null;
}
export function goalFacts(a: ReturnType<typeof designAssessment>, goal: DesignGoal) {
  return a.facts.filter((f) =>
    goal === 'repeat' ? f.kind === 'rhythm' : goal === 'contrast' ? f.kind === 'emphasis' : false,
  );
}
/** Reorder only same-pants/same-shoes top variants. Unknown evidence prevents group ordering. */
export function rankDesignVariants<T extends Pick<Outfit, 'itemIds' | 'occasion'>>(
  rows: T[],
  items: Garment[],
  goal: DesignGoal,
  enabled: readonly string[] = defaultPurchasePrinciples,
) {
  const assessments = rows.map((r) => designAssessment(r, items, enabled)),
    ordered = [...rows],
    groups = new Map<string, number[]>();
  assessments.forEach((a, i) => {
    if (a.base) {
      const key = JSON.stringify([rows[i].occasion, a.base]);
      groups.set(key, [...(groups.get(key) || []), i]);
    }
  });
  const promoted: T[] = [];
  if (goal !== 'none')
    for (const indices of groups.values()) {
      const flags = indices.map((i) => goalMatch(assessments[i], goal));
      if (
        indices.length < 2 ||
        flags.some((f) => f === null) ||
        !flags.includes(true) ||
        !flags.includes(false)
      )
        continue;
      const sorted = [
        ...indices.filter((i) => goalMatch(assessments[i], goal)),
        ...indices.filter((i) => !goalMatch(assessments[i], goal)),
      ];
      indices.forEach((slot, j) => {
        ordered[slot] = rows[sorted[j]];
        if (sorted[j] > slot) promoted.push(rows[sorted[j]]);
      });
    }
  return { rows: ordered, promoted };
}
export function comparePurchaseDesign(
  outfit: Outfit,
  product: Garment,
  owned: Garment | undefined,
  items: Garment[],
  goal: DesignGoal,
  enabled: readonly string[] = defaultPurchasePrinciples,
) {
  if (!owned || product.category !== '상의' || owned.category !== '상의') return null;
  const now = {
    ...outfit,
    id:
      'purchase-owned:' +
      JSON.stringify(outfit.itemIds.map((id) => (id === product.id ? owned.id : id))),
    itemIds: outfit.itemIds.map((id) => (id === product.id ? owned.id : id)),
  };
  const current = designAssessment(now, items, enabled),
    purchase = designAssessment(outfit, [...items, product], enabled),
    fixedIds = outfit.itemIds.filter((id) => id !== product.id);
  if (!current.complete || !purchase.complete || (!current.facts.length && !purchase.facts.length))
    return {
      now,
      fixedIds,
      currentFacts: [] as DesignFact[],
      purchaseFacts: [] as DesignFact[],
      verdict: 'insufficient' as const,
      reason:
        '고정한 하의·신발과 두 상의의 확인된 색 관계 또는 적용할 자료 근거가 부족해 구매 전후 효과 판단을 보류해요.',
    };
  const a = goalMatch(current, goal),
    b = goalMatch(purchase, goal),
    winner = a !== null && b !== null && a !== b ? (b ? 'purchase' : 'owned') : 'both';
  return {
    now,
    fixedIds,
    currentFacts: current.facts,
    purchaseFacts: purchase.facts,
    verdict: winner,
    reason:
      winner === 'both'
        ? '색 반복과 대비의 방향을 비교할 수 있지만, 색 원리만으로 구매나 전체 코디의 우열을 정하지 않아요.'
        : `${goal === 'repeat' ? '색 반복' : '흑백 대비'}를 우선한다는 직접 선택에 한해 ${winner === 'purchase' ? '구매 후보' : '보유 상의'} 구성을 먼저 참고해요. 다른 미적 우열이나 구매 권장 결론은 아니에요.`,
  };
}
