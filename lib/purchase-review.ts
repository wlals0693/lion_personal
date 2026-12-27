import {purchaseCandidateAssessment,productPartnerHint,purchaseSignature,confirmedLongKnit,confirmedLongBottom,confirmedShorts,excludedPurchaseDefault} from './purchase-selection';
// Offline purchase exploration. Metadata relations and structural candidates, NOT fit scores.
import { categoryForType, garmentTypes, colors, type Garment, type Outfit, type WearRecord } from './types';
import {
  designAssessment,
  goalMatch,
  goalFacts,
  comparePurchaseDesign,
  type DesignGoal,
} from './purchase-design';
import { recordedActivity } from './personalization';
const key = (ids: readonly string[]) => JSON.stringify([...ids].sort());
const known = (value: string | undefined) =>
  !!value?.trim() && !['잘 모르겠어요', 'unknown', '기타'].includes(value);
export type PurchasePattern = {
  category: string;
  attribute: 'color' | 'style';
  value: string;
  outfits: number;
  items: number;
};
export function purchasePatterns(
  items: Garment[],
  likes: readonly string[],
  records: readonly WearRecord[],
) {
  const active = new Map(items.filter((g) => !g.excluded).map((g) => [g.id, g]));
  const compositions = new Map<string, string[]>();
  const accept = (ids: string[]) => {
    if (
      ids.length < 2 ||
      ids.length > 4 ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !active.has(id))
    )
      return;
    compositions.set(key(ids), ids);
  };
  for (const like of new Set(likes)) {
    if (like.startsWith('outfit:')) accept(like.slice(7).split(':'));
  }
  for (const record of recordedActivity(records)) if (record.id?.trim()) accept(record.itemIds);
  const patterns = new Map<
    string,
    {
      category: string;
      attribute: 'color' | 'style';
      value: string;
      compositions: Set<string>;
      items: Set<string>;
    }
  >();
  for (const [composition, ids] of compositions)
    for (const id of ids) {
      const g = active.get(id)!;
      for (const attribute of ['color', 'style'] as const) {
        if (!known(g[attribute])) continue;
        const k = JSON.stringify([g.category, attribute, g[attribute]]);
        const p = patterns.get(k) || {
          category: g.category,
          attribute,
          value: g[attribute],
          compositions: new Set<string>(),
          items: new Set<string>(),
        };
        p.compositions.add(composition);
        p.items.add(g.id);
        patterns.set(k, p);
      }
    }
  return {
    positiveExactOutfits: compositions.size,
    patterns: [...patterns.values()]
      .filter((p) => p.compositions.size >= 2 && p.items.size >= 2)
      .map((p) => ({
        category: p.category,
        attribute: p.attribute,
        value: p.value,
        outfits: p.compositions.size,
        items: p.items.size,
      })),
  };
}
export function reviewPurchase(
  items: Garment[],
  product: Garment,
  likes: readonly string[] = [],
  records: readonly WearRecord[] = [],
  options: { designGoal?: DesignGoal; principles?: readonly string[]; preferredStyles?:string[]; occasion?:string } = {},
) {
  const active = [
    ...new Map(
      items.filter((g) => !g.excluded && g.id !== product.id).map((g) => [g.id, g]),
    ).values(),
  ];
  const history = purchasePatterns(active, likes, records);
  // Same broad category/style is not evidence of purchase redundancy.
  const usable = (g: Garment, k: 'type'|'color'|'style'|'sleeve'|'pattern') =>
    known(g[k]) && !['확인 필요','미확인'].includes(g[k] || '') && !(g.uncertainFields || []).includes(k) &&
    (k !== 'color' || (colors.includes(g.color) && g.color !== '멀티컬러')) &&
    (k !== 'pattern' || !['확인 필요','없음'].includes(g.pattern || ''));
  const typed = (g: Garment) => usable(g,'type') && !!g.type && g.type !== 'other' && !(g.uncertainFields || []).includes('category') &&
    g.type in garmentTypes && categoryForType(g.type,g.category) === g.category;
  const same = active.filter((g) => g.category === product.category);
  const comparisons = same.map(item => {
    if (!typed(product) || !typed(item)) return {item,state:'insufficient' as const,matched:[] as string[]};
    if (item.type !== product.type) return {item,state:'none' as const,matched:[] as string[]};
    const sleeveKnown=usable(product,'sleeve')&&usable(item,'sleeve');
    if(sleeveKnown&&product.sleeve!==item.sleeve)return {item,state:'none' as const,matched:[] as string[]};
    const matched=['type',...(['color','style','sleeve','pattern'] as const).filter(k=>usable(product,k)&&usable(item,k)&&product[k]===item[k])];
    const supported=matched.includes('color')||(matched.includes('sleeve')&&matched.includes('pattern'));
    const enoughToExclude=usable(product,'color')&&usable(item,'color')&&sleeveKnown&&usable(product,'pattern')&&usable(item,'pattern');
    return {item,state:supported?'overlap' as const:enoughToExclude?'none' as const:'insufficient' as const,matched};
  });
  const overlaps = comparisons.filter(v=>v.state==='overlap');
  const substitutes = overlaps.filter(v=>v.matched.includes('color')&&v.matched.includes('style'));
  const pendingOverlapCount=comparisons.filter(v=>v.state==='insufficient').length;
  const overlapState = overlaps.length ? 'overlap' : !typed(product)||pendingOverlapCount ? 'insufficient' : 'none';
  // Bound work explicitly; spread picks across each category, including its last item.
  const by = (category: Garment['category']) => {
    const all = active.filter((g) => g.category === category && !(confirmedLongKnit(product)&&confirmedShorts(g)));
    if(all.length<=12)return all;
    const signatures=new Set<string>(),shortlist:Garment[]=[],remaining=[...all];
    // Scan every item before the fixed combination cap: a strong middle/tail item is not lost to registration order.
    while(remaining.length&&shortlist.length<6){remaining.sort((a,b)=>(confirmedLongKnit(product)?Number(confirmedLongBottom(b))-Number(confirmedLongBottom(a)):0)||productPartnerHint(product,b)-productPartnerHint(product,a)||Number(signatures.has(purchaseSignature([a])))-Number(signatures.has(purchaseSignature([b])))||a.id.localeCompare(b.id));const next=remaining.shift()!;shortlist.push(next);signatures.add(purchaseSignature([next]));}
    const rest=all.filter(g=>!shortlist.includes(g)).sort((a,b)=>a.id.localeCompare(b.id));
    for(let i=0;i<6&&rest.length;i++)shortlist.push(rest[Math.round(i*(rest.length-1)/5)]);
    return [...new Map(shortlist.map(g=>[g.id,g])).values()];
  };
  const pools = {
    top: product.category === '상의' ? [product] : by('상의'),
    bottom: product.category === '하의' ? [product] : by('하의'),
    shoe: product.category === '신발' ? [product] : by('신발'),
    dress: product.category === '원피스' ? [product] : by('원피스'),
  };
  const pool: Outfit[] = [];
  const add = (parts: Garment[]) => {
    if (product.category === '아우터') parts = [...parts, product];
    if (!parts.some((g) => g.id === product.id) || excludedPurchaseDefault(parts)) return;
    const itemIds = parts.map((g) => g.id);
    pool.push({
      id: 'purchase-candidate:' + JSON.stringify(itemIds),
      itemIds,
      title: '상품과 함께 구성한 코디',
      occasion: options.occasion || '구매 검토 (상황 미지정)',
    });
  };
  for (const t of pools.top)
    for (const b of pools.bottom) for (const s of pools.shoe) add([t, b, s]);
  for (const d of pools.dress) for (const s of pools.shoe) add([d, s]);
  const map = new Map([...active, product].map((g) => [g.id, g]));
  const designGoal = options.designGoal || 'none';
  const design = new Map(
    pool.map((o) => [o.id, designAssessment(o, o.itemIds.map(id=>map.get(id)!), options.principles)]),
  );
  const assessments=new Map(pool.map(o=>[o.id,purchaseCandidateAssessment(o,product,o.itemIds.map(id=>map.get(id)!),options.preferredStyles,options.principles)]));
  const flags = pool.map((o) => goalMatch(design.get(o.id)!, designGoal));
  const canPrioritize =
    flags.length > 1 &&
    flags.every((f) => f !== null) &&
    flags.includes(true) &&
    flags.includes(false);
  const hasPattern = (o: Outfit, p: PurchasePattern) =>
    o.itemIds.some((id) => {
      const g = map.get(id)!;
      return g.category === p.category && g[p.attribute] === p.value;
    });
  const varyingPatterns = history.patterns.filter((p) => pool.some((o) => !hasPattern(o, p)));
  const matches = (o: Outfit) => varyingPatterns.filter((p) => hasPattern(o, p));
  function select(useDesign: boolean, useHistory = true) {
    const novelty = new Set<string>(),
      remaining = [...pool],
      selected: Outfit[] = [];
    const near=(o:Outfit)=>selected.length?Math.max(...selected.map(old=>{
      const a=o.itemIds.filter(id=>id!==product.id),b=old.itemIds.filter(id=>id!==product.id);
      const same=purchaseSignature(a.map(id=>map.get(id)!))===purchaseSignature(b.map(id=>map.get(id)!));
      return (same?0.95:0)+0.3*a.filter(id=>b.includes(id)).length/Math.max(a.length,b.length);
    })):0;
    const utility=(o:Outfit)=>(assessments.get(o.id)?.score||0)-near(o);
    while (remaining.length && selected.length < 6) {
      const utilities=new Map(remaining.map(o=>[o.id,utility(o)]));
      remaining.sort(
        (a, b) =>
          (confirmedLongKnit(product)?Number(b.itemIds.some(id=>confirmedLongBottom(map.get(id)!)))-Number(a.itemIds.some(id=>confirmedLongBottom(map.get(id)!))):0) ||
          (useDesign && canPrioritize
            ? Number(goalMatch(design.get(b.id)!, designGoal)) -
              Number(goalMatch(design.get(a.id)!, designGoal))
            : 0) ||
          utilities.get(b.id)!-utilities.get(a.id)! ||
          (useHistory ? Number(matches(b).length > 0) - Number(matches(a).length > 0) : 0) ||
          b.itemIds.filter((id) => id !== product.id && !novelty.has(id)).length -
            a.itemIds.filter((id) => id !== product.id && !novelty.has(id)).length ||
          (useHistory ? Number(matches(b).length > 0) - Number(matches(a).length > 0) : 0),
      );
      const next = remaining.shift()!;
      selected.push(next);
      next.itemIds.forEach((id) => novelty.add(id));
    }
    return selected;
  }
  const baseline = select(false),
    selected = select(true),
    withoutHistory = select(true, false);
  const outfits = selected.map((outfit) => {
    const partners = outfit.itemIds.filter((id) => id !== product.id).map((id) => map.get(id)!);
    const relations = partners
      .map((g) =>
        known(product.color) && known(g.color) && product.color === g.color
          ? `${product.name}와 ${g.name}의 입력 색상은 ${product.color}로 같아요.`
          : known(product.style) && known(g.style) && product.style === g.style
            ? `${product.name}와 ${g.name}의 입력 스타일은 ${product.style}로 같아요.`
            : known(product.color) && known(g.color)
              ? `${product.name}의 ${product.color}와 ${g.name}의 ${g.color} 배색을 비교할 수 있어요.`
              : null,
      )
      .filter((v): v is string => !!v)
      .slice(0, 2);
    const substitute = substitutes[0]?.item;
    return {
      outfit,
      selectionReasons:[...assessments.get(outfit.id)!.reasons,...(confirmedLongKnit(product)&&partners.some(confirmedLongBottom)?[{change:0,text:'확인된 긴팔 니트에는 확인된 긴바지를 먼저 보여주는 구매 기본 규칙을 적용했어요. 계절·보온성 판단은 아니에요.'}]:[])],
      designEffect:
        canPrioritize &&
        goalMatch(design.get(outfit.id)!, designGoal) === true &&
        (baseline.findIndex((o) => o.id === outfit.id) < 0 ||
          baseline.findIndex((o) => o.id === outfit.id) > selected.indexOf(outfit))
          ? baseline.some((o) => o.id === outfit.id)
            ? 'promoted'
            : 'included'
          : null,
      designFacts: goalFacts(design.get(outfit.id)!, designGoal),
      designComparison: comparePurchaseDesign(
        outfit,
        product,
        substitute || same[0],
        active,
        designGoal,
        options.principles,
      ),
      relations,
      pattern:
        matches(outfit).length &&
        (withoutHistory.findIndex((o) => o.id === outfit.id) < 0 ||
          withoutHistory.findIndex((o) => o.id === outfit.id) > selected.indexOf(outfit))
          ? matches(outfit)[0]
          : null,
      replacement: substitute
        ? {
            item: substitute,
            outfit: {
              ...outfit,
              id:
                'purchase-substitute:' +
                JSON.stringify(
                  outfit.itemIds.map((id) => (id === product.id ? substitute.id : id)),
                ),
              itemIds: outfit.itemIds.map((id) => (id === product.id ? substitute.id : id)),
            },
            reason:
              '확인한 세부 종류·입는 자리·색상·스타일이 같아 같은 자리에 넣어본 속성 기반 대체 후보예요. 형태·실제 어울림은 미확인이에요.',
          }
        : null,
    };
  });
  const missingOptions: string[][] = [];
  if (product.category !== '원피스')
    missingOptions.push([
      ...(!pools.top.length ? ['상의'] : []),
      ...(!pools.bottom.length ? ['하의'] : []),
      ...(!pools.shoe.length ? ['신발'] : []),
    ]);
  if (!['상의', '하의'].includes(product.category))
    missingOptions.push([
      ...(!pools.dress.length ? ['원피스'] : []),
      ...(!pools.shoe.length ? ['신발'] : []),
    ]);
  return {
    defaultExcludedShorts:confirmedLongKnit(product)?active.filter(confirmedShorts).length:0,
    overlapState,
    pendingOverlapCount,
    overlaps,
    substitutes,
    outfits,
    history,
    generated: pool.length,
    bounded: active.some((g) => active.filter((v) => v.category === g.category).length > 12),
    missing: pool.length ? [] : missingOptions.sort((a, b) => a.length - b.length)[0] || [],
  };
}
export type PurchaseReview = ReturnType<typeof reviewPurchase>;
