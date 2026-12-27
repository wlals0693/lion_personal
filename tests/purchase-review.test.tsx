import test from 'node:test';
import assert from 'node:assert/strict';
import type { Garment, WearRecord } from '../lib/types';
import { reviewPurchase, purchasePatterns } from '../lib/purchase-review';
const g = (
  id: string,
  category: Garment['category'],
  color = '화이트',
  style = '캐주얼',
): Garment => ({
  id,
  name: id,
  category,
  type: category==='상의'?'t_shirt':category==='하의'?'trousers':category==='신발'?'sneakers':category==='원피스'?'dress':'jacket',
  color,
  style,
  image: 'data:image/svg+xml,<svg/>',
  source: 'upload',
  excluded: false,
  createdAt: '2026-12-13',
});
const items = [
  g('top1', '상의'),
  g('top2', '상의', '화이트', '미니멀'),
  g('bottom1', '하의', '차콜'),
  g('bottom2', '하의', '블랙'),
  g('shoe1', '신발', '화이트', '스포티'),
  g('shoe2', '신발', '블랙', '클래식'),
  g('shoe3', '신발', '브라운', '클래식'),
];
const product = g('transient', '상의');
const wear = (ids: string[], date = '2026-12-11'): WearRecord => ({
  id: 'real-saved-' + date,
  itemIds: ids,
  date,
  status: 'recorded',
  note: '',
});
test('offline purchase uses real comparable attributes, exact same-slot substitutes and never alternating placeholders', () => {
  const before = JSON.stringify(items),
    r = reviewPurchase(items, product);
  assert.deepEqual(
    r.substitutes.map((v) => v.item.id),
    ['top1'],
  );
  assert.ok(r.overlaps.some((v) => v.item.id === 'top2' && v.matched.includes('color') && !v.matched.includes('style')));
  assert.ok(r.outfits.length > 1 && r.outfits.every((v) => v.replacement?.item.id === 'top1'));
  for (const row of r.outfits) {
    assert.ok(row.outfit.itemIds.includes(product.id));
    assert.deepEqual(
      row.replacement!.outfit.itemIds,
      row.outfit.itemIds.map((id) => (id === product.id ? 'top1' : id)),
    );
    assert.ok(row.relations.length);
  }
  assert.equal(JSON.stringify(items), before);
  assert.equal(r.history.positiveExactOutfits, 0);
});
test('purchase separates no similar from insufficient facts and missing structural category', () => {
  assert.equal(
    reviewPurchase(items, { ...product, type:'hoodie', color: '레드', style: '클래식' }).overlapState,
    'none',
  );
  assert.equal(
    reviewPurchase(items, { ...product, color: '잘 모르겠어요', style: '잘 모르겠어요' })
      .overlapState,
    'insufficient',
  );
  const noShoes = reviewPurchase(
    items.filter((v) => v.category !== '신발'),
    product,
  );
  assert.equal(noShoes.outfits.length, 0);
  assert.deepEqual(noShoes.missing, ['신발']);
  assert.equal(
    reviewPurchase(
      items.map((v) => ({ ...v, excluded: true })),
      product,
    ).generated,
    0,
  );
  const dress = g('dress', '원피스');
  assert.deepEqual(reviewPurchase([dress], g('outer', '아우터')).missing, ['신발']);
});
test('taste patterns require distinct compositions and different owned items; duplicates/planned/demo do not create support', () => {
  const ids = ['top1', 'bottom1', 'shoe1'];
  const records = [
    wear(ids),
    wear(ids, '2026-12-12'),
    { ...wear(ids), status: 'planned' as const },
    { ...wear(['top2', 'bottom2', 'shoe2']), id: 'sample-record-1' },
  ];
  const r = purchasePatterns(
    items,
    ['outfit:' + ids.join(':'), 'outfit:' + ids.join(':')],
    records,
  );
  assert.equal(r.positiveExactOutfits, 1);
  assert.deepEqual(r.patterns, []);
  const two = purchasePatterns(items, [], [wear(ids), wear(['top2', 'bottom2', 'shoe2'])]);
  assert.equal(two.positiveExactOutfits, 2);
  const likesOnly = purchasePatterns(
    items,
    ['outfit:top1:bottom1:shoe1', 'outfit:top2:bottom2:shoe2'],
    [],
  );
  assert.deepEqual(likesOnly.patterns, two.patterns);
  assert.equal(purchasePatterns(items, [], [{ ...wear(ids), id: '' }]).positiveExactOutfits, 0);
  assert.ok(
    two.patterns.some(
      (p) =>
        p.category === '상의' && p.attribute === 'color' && p.value === '화이트' && p.items === 2,
    ),
  );
  assert.equal(
    purchasePatterns(items, [], [wear(['top1', 'missing', 'shoe1'])]).positiveExactOutfits,
    0,
  );
});
test('weak shared attributes can break structural diversity ties for novel shopping combinations, not ordinary ranking or single-item dislike', () => {
  const records = [wear(['top1', 'bottom1', 'shoe2']), wear(['top2', 'bottom2', 'shoe3'])];
  const r = reviewPurchase(items, product, [], records),
    plain = reviewPurchase(items, product);
  assert.ok(plain.outfits[0].outfit.itemIds.includes('shoe1'));
  assert.ok(r.outfits[0].outfit.itemIds.includes('shoe2'));
  assert.ok(r.outfits.some((v) => v.outfit.itemIds.includes('shoe1')));
  assert.equal(r.outfits[0].outfit.evaluation, undefined);
  assert.ok(r.outfits.every((v) => v.outfit.itemIds.includes('transient')));
});
test('bounded purchase examples diversify owned partners and keep the last category item reachable', () => {
  const many = [
    ...items.filter((g) => g.category !== '신발'),
    ...Array.from({ length: 20 }, (_, i) => g('shoe' + i, '신발')),
  ];
  const r = reviewPurchase(many, product);
  assert.equal(r.bounded, true);
  assert.equal(r.outfits.length, 6);
  assert.equal(
    new Set(r.outfits.flatMap((v) => v.outfit.itemIds.filter((id) => id.startsWith('shoe')))).size,
    6,
  );
  assert.ok(r.generated <= 1728);
  assert.equal(
    r.outfits.some((v) => v.outfit.itemIds.includes('transient')),
    true,
  );
});

test('observed taste pattern never claims it promoted a shopping example already first without history', () => {
  const confirmed = items.map((item) =>
    item.id === 'shoe1' || item.id === 'shoe3'
      ? { ...item, style: '클래식' }
      : item.id === 'shoe2'
        ? { ...item, style: '스포티' }
        : item,
  );
  const records = [wear(['top1', 'bottom1', 'shoe1']), wear(['top2', 'bottom2', 'shoe3'])],
    baseline = reviewPurchase(confirmed, product),
    withHistory = reviewPurchase(confirmed, product, [], records);
  assert.equal(withHistory.outfits[0].outfit.id, baseline.outfits[0].outfit.id);
  assert.equal(withHistory.outfits[0].pattern, null);
});

test('purchase redundancy requires detailed type/layer and additional facts, never casual/category alone',()=>{
 const knit={...g('new-knit','상의','베이지'),type:'knit_sweater' as const,sleeve:'long' as const,pattern:'무지'};
 const tee={...g('navy-graphic-tee','상의','네이비'),type:'t_shirt' as const,sleeve:'short' as const,pattern:'그래픽'};
 const zip={...g('black-zip-hood','상의','블랙'),type:'hoodie' as const,sleeve:'long' as const};
 const owned={...knit,id:'owned-knit'};
 const otherColorKnit={...owned,id:'brown-knit',color:'브라운'};
 const unknown={...owned,id:'unknown',type:'unknown' as const};
 const sameColorTee={...tee,id:'beige-tee',color:'베이지'};
 const r=reviewPurchase([tee,zip,owned,otherColorKnit,unknown,sameColorTee,...items.filter(g=>g.category!=='상의')],knit);
 assert.deepEqual(r.overlaps.map(v=>v.item.id),['owned-knit','brown-knit']);assert.equal(r.pendingOverlapCount,1);
 assert.ok(r.outfits.length);assert.ok(r.overlaps.every(v=>v.matched.includes('type')));
 assert.equal(reviewPurchase([tee,zip,sameColorTee],knit).overlapState,'none');
 assert.equal(reviewPurchase([unknown],knit).overlapState,'insufficient');
 assert.equal(reviewPurchase([{...owned,type:'other'}],knit).overlapState,'insufficient');
 assert.equal(reviewPurchase([{...owned,uncertainFields:['category']}],knit).overlapState,'insufficient');
 assert.equal(reviewPurchase([owned],{...knit,type:'unknown'}).overlapState,'insufficient');
 assert.equal(reviewPurchase([{...owned,uncertainFields:['type']}],knit).overlapState,'insufficient');
 assert.equal(reviewPurchase([{...owned,sleeve:'short'}],knit).overlapState,'none');
 assert.equal(reviewPurchase([{...owned,category:'아우터',type:'jacket'}],knit).overlaps.length,0);
 const styleOnly={...owned,color:'네이비',sleeve:'unknown' as const,pattern:''};
 assert.equal(reviewPurchase([styleOnly],knit).overlapState,'insufficient');
});
