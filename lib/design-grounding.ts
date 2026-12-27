import knowledge from '../scripts/outfit_knowledge.json';

// Rechecked against primary sources on 2026-12-12. Paraphrases, not outfit verdicts.
export const reviewedPrinciples = [
  {
    id: 'fit-rhythm',
    sourceId: 'fit-design',
    locator: 'PDF p.4, Rhythm',
    criterionId: 'rhythm',
    paraphrase: '패턴이나 색의 반복은 시선을 디자인의 다른 부분으로 이끌 수 있다.',
  },
  {
    id: 'fit-emphasis',
    sourceId: 'fit-design',
    locator: 'PDF p.4, Emphasis; p.3, Color',
    criterionId: 'emphasis',
    paraphrase: '강조는 시선의 중심을 만들며 색의 악센트·특징적인 형태·디테일·대비로 만들 수 있다.',
  },
  {
    id: 'usu-rhythm',
    sourceId: 'usu-design',
    locator: 'Rhythm, repetition paragraph',
    criterionId: 'rhythm',
    paraphrase: '반복은 패턴·선·형태·색·질감이 다시 나타나는 것이다.',
  },
  {
    id: 'usu-harmony',
    sourceId: 'usu-design',
    locator: 'Harmony, final paragraph; Conclusion',
    criterionId: 'ensemble',
    paraphrase:
      '앙상블의 부분은 원하는 전체 인상을 위해 함께 작동하며 조화에는 관찰자의 주관이 개입한다.',
  },
] as const;

export function designGuide() {
  return {
    reviewVersion: '2026-12-12.1',
    knowledgeVersion: knowledge.version,
    criteria: knowledge.criteria,
    reviewedPrinciples: reviewedPrinciples.map((p) => ({
      ...p,
      url: knowledge.sources.find((s) => s.id === p.sourceId)!.url,
    })),
    scope: knowledge.scope,
  };
}
export const groundingInstructions = `후보 선택 전에 아래 검토한 원칙을 사진의 구체적인 관찰 관계에 적용한다. 원칙은 선택 후 출처를 붙이는 장식이 아니다.
동일한 상의·하의에 다른 신발 후보가 있으면, 공통 의류는 고정하고 신발의 보이는 색·배색·형태 때문에 연결 또는 대비가 어떻게 달라지는지 먼저 비교한 뒤 선택한다.
반복이 있다고 반드시 더 좋거나 대비가 있다고 나쁜 것은 아니다. 두 대안이 비슷하면 차이가 작다고 말한다. 사진 특징→적용한 원칙→대안과 차이→이번 상황에서 택한 이유의 연결을 확인하며, 관찰 근거가 없으면 보류한다.
현재 후보에 없는 옷은 미보유·가상 대안으로 구분하고 실제 보유 코디 평가인 것처럼 제안하지 않는다.`;
