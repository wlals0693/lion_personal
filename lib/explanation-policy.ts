import type { OutfitEvaluation } from './types';

export const visualSpecificityInstructions = `옷장 reviewed 표시나 같은 모델의 observations는 소재·브랜드·세부 위치의 독립적인 확인 근거가 아니다. 신뢰할 수 있는 항목별 확인 정보가 없으므로 브랜드/상품명·가죽/스웨이드 같은 정확한 소재·설포/혀/힐탭/뒤꿈치 등 작은 배색의 정확한 위치를 설명에 넣지 않는다. 필요 없는 세부를 추측하지 말고 '신발의 밝은 부분' 같은 넓은 색·배색과 두 아이템의 구체적 연결을 쓴다. 위치가 불확실하면 생략하며 다른 위치를 정답으로 고쳐 만들지 않는다.`;

// No per-attribute verified provenance exists yet. Known high-risk specifics are
// omitted even if a model repeats them as observations or the item is reviewed.
export function hasUnsupportedSpecificClaim(value: string): boolean {
  return /스웨이드|스웨드|가죽|캐시미어|폴리에스터|나일론|실크|비스코스|메리노|양모|폴리아미드|폴리우레탄|(?:면|울|모|린넨|리넨)\s*(?:소재|원단|혼방|섬유|재질|\d+\s*%)|\b(?:suede|leather|cotton|polyester|nylon|cashmere|silk|wool|linen)\b|나이키|아디다스|뉴발란스|뉴에라|에어포스|이지\s*폼|\b(?:nike|adidas|new\s*balance|new\s*era|air\s*force|yeezy)\b|설포|힐탭|뒤축|뒤꿈치|발뒤꿈치|혀\s*(?:의|에|쪽|부분)|\b(?:heel|tongue|toebox|toe\s*box)\b/i.test(
    value,
  );
}

export const explanationInstructions = `설명은 사용자에게 제안하는 말투로 쓴다. 이유는 최대 두 개, 각각 110자 이내 한 문장이다.
첫 이유는 사진에서 보이는 두 아이템의 구체적 관계, 두 번째는 다른 관계나 이번 외출 상황을 설명한다. 같은 내용을 바꿔 말하지 않는다.
예: 브라운 니트와 신발의 색을 연결하고, 워싱 데님으로 표면에 변화를 줬어요.
시각적 흐름·전체적 조화·밸런스라는 말만으로 설명하지 말고 무엇이 어떻게 연결되는지 말한다.
따뜻함·편안함·통기성·활동성·체형 보완·실제 착용 기장·정확한 소재 성분·브랜드 상품명은 사진에서 확정하지 않는다.
부드러워 보이는 표면 같은 관찰과 실제 촉감은 구분한다. 색 반복이나 패턴 개수는 필수 규칙이 아니며, 대비와 패턴 혼합도 적합할 수 있다.
criterionId는 실제 관찰 관계에 적용한 일반 원칙만 지정한다. 근거가 없으면 설명을 만들어내지 않는다.
${visualSpecificityInstructions}`;

// A narrow language guard, not a factuality classifier or a compatibility score.
export function hasUnverifiableClaim(value: string): boolean {
  // Color temperature is a visual description, not evidence of garment warmth.
  // Only the explicit adjectival color phrase is exempt; other thermal claims remain blocked.
  const thermalText = value.replace(/따뜻한\s+(?:느낌의\s+)?(?:(?:밝은|어두운|짙은|연한)\s+)?(?:황갈색|갈색|브라운|베이지|오렌지|주황색|붉은색|빨간색|레드|웜톤|색감|색조|색상|톤|색(?=\s|[,.·]|이|을|은|의|으로|과|도|만|에))/g, (phrase, offset, original) =>
    /^\s*(?:니트|상의|하의|바지|재킷|자켓|코트|옷|신발|운동화|부츠|소재|원단)/.test(original.slice(offset + phrase.length)) ? phrase : '색조');
  return (
    hasUnsupportedSpecificClaim(value) ||
    /착용감|편안|편하|편해|따뜻|보온|통기성|활동성|체형\s*보완|다리가\s*(길|길어)|허리(?:가|를)\s*강조|기장(?:이|을)\s*짧/.test(
      thermalText,
    )
  );
}

export function refineExplanation(
  reasons: OutfitEvaluation['reasons'],
  facts: NonNullable<OutfitEvaluation['observations']>,
): {
  reasons: OutfitEvaluation['reasons'];
  observations: typeof facts;
  explanationStatus: 'available' | 'withheld';
} {
  const observations = facts.filter(
    (f) => !hasUnverifiableClaim(f.fact) && !isGenericDesignStatement(f.fact),
  );
  const seen = new Set<string>();
  const safe = reasons
    .filter((r) => {
      const message = r.observation.trim();
      if (
        !message ||
        message.length > 110 ||
        hasUnverifiableClaim(message) ||
        isGenericDesignStatement(message) ||
        seen.has(message) ||
        !r.itemIds ||
        new Set(r.itemIds).size < 2
      )
        return false;
      const evidence = observations.filter(
        (f) => r.itemIds!.includes(f.itemId) && (r.aspect === 'overall' || r.aspect === f.aspect),
      );
      if (!r.itemIds.every((id) => evidence.some((f) => f.itemId === id))) return false;
      seen.add(message);
      return true;
    })
    .slice(0, 2)
    .map((r) => {
      const evidence = observations.filter(
        (f) => r.itemIds!.includes(f.itemId) && (r.aspect === 'overall' || r.aspect === f.aspect),
      );
      return {
        ...r,
        observation: r.observation.trim(),
        evidenceIds: evidence.map((f) => f.id),
        evidence: evidence.map((f) => f.fact).join(' / '),
      };
    });
  return { reasons: safe, observations, explanationStatus: safe.length ? 'available' : 'withheld' };
}

// Reject only known content-free statements for citation eligibility. This is a
// narrow language guard, NOT photo verification, semantic scoring or a rank bonus.
export function isGenericDesignStatement(value: string): boolean {
  const plain = value.replace(/[\s.!?,·。]/g, '');
  return new Set([
    '아이템이보인다',
    '아이템이보여요',
    '옷이보인다',
    '옷이보여요',
    '의류가보인다',
    '의류가보여요',
    '색이있다',
    '색상이보인다',
    '색이보여요',
    '무난해요',
    '잘어울려요',
    '조화로워요',
    '전체적으로조화로워요',
    '전체적조화',
    '전체적으로잘어울려요',
    '밸런스가좋아요',
    '디자인원칙에맞아요',
    '좋은조합이에요',
    '시각적흐름이좋아요',
  ]).has(plain);
}

// Presentation-only clone. Never mutates its input or changes selection/order or a
// decision gate. Unsafe facts cannot remain as support for a surviving citation.
export function evaluationForDisplay(value: OutfitEvaluation): OutfitEvaluation {
  const observations = (value.observations || []).filter((f) => !hasUnverifiableClaim(f.fact));
  const removed = new Set(
    (value.observations || []).filter((f) => hasUnverifiableClaim(f.fact)).map((f) => f.id),
  );
  const reasons = value.reasons
    .filter(
      (r) =>
        !hasUnverifiableClaim(r.observation) &&
        !hasUnverifiableClaim(r.evidence || '') &&
        !hasUnverifiableClaim(r.principle || '') &&
        !r.evidenceIds?.some((id) => removed.has(id)),
    )
    .filter((r) => {
      if (!r.sources?.length) return true;
      const refs = r.evidenceIds || [];
      const facts = observations.filter((f) => refs.includes(f.id));
      return (
        refs.length >= 2 &&
        facts.length === refs.length &&
        new Set(facts.map((f) => f.itemId)).size >= 2
      );
    });
  return {
    ...value,
    observations,
    reasons: reasons.length
      ? reasons
      : [{ aspect: 'overall', observation: '사진 근거에 맞는 구체적인 설명은 확인하지 못했어요.' }],
    explanationStatus: reasons.length ? value.explanationStatus : 'withheld',
    contextReason: hasUnverifiableClaim(value.contextReason)
      ? '구체적인 상황 설명은 추가 확인이 필요해요.'
      : value.contextReason,
    limitations: value.limitations.filter((s) => !hasUnverifiableClaim(s)).length
      ? value.limitations.filter((s) => !hasUnverifiableClaim(s))
      : ['세부 정보는 추가 확인이 필요해요.'],
  };
}
