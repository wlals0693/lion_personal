import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { layerCloset } from './fixtures/layer-closet';
import { outfitCandidates } from '../lib/outfit-evaluation';
import { OutfitCollage } from '../components/ui';
import { reviewPurchase } from '../lib/purchase-review';
const layers = (ids: string[], items = layerCloset()) =>
  ids.filter((id) => items.find((g) => g.id === id)?.category === '아우터');
test('15-item synthetic wardrobe includes core and single optional layer within 36/24 budgets; fixed outer is mandatory once', () => {
  const items = layerCloset(),
    rows = outfitCandidates(items, '일상·산책', undefined, 0, 36);
  assert.ok(rows.some((o) => layers(o.itemIds).length === 0));
  assert.ok(rows.some((o) => layers(o.itemIds).length === 1));
  assert.ok(rows.length <= 36);
  assert.equal(new Set(rows.flatMap((o) => o.itemIds)).size, 15);
  assert.ok(rows.every((o) => layers(o.itemIds).length <= 1));
  const fixed = outfitCandidates(items, '일상·산책', 'layer-outer-1', 0, 36);
  assert.ok(fixed.length > 0);
  assert.ok(
    fixed.every((o) => o.itemIds.includes('layer-outer-1') && layers(o.itemIds).length === 1),
  );
  const excluded = items.map((g) => ({ ...g, excluded: g.id === 'layer-outer-1' }));
  assert.deepEqual(outfitCandidates(excluded, '일상·산책', 'layer-outer-1'), []);
  assert.ok(
    outfitCandidates(excluded, '일상·산책', undefined, 0, 36).every(
      (o) => !o.itemIds.includes('layer-outer-1'),
    ),
  );
});
test('large synthetic wardrobe keeps the hard apparel budget and fixed layer; renderer labels outer as a fourth piece', () => {
  const items = layerCloset();
  items.push(...Array.from({ length: 30 }, (_, i) => ({ ...items[0], id: 'large-top-' + i })));
  for (const anchor of [undefined, 'layer-outer-0']) {
    const rows = outfitCandidates(items, '출근·등교', anchor, 0, 36);
    assert.ok(rows.length <= 36);
    assert.ok(new Set(rows.flatMap((o) => o.itemIds)).size <= 24);
    if (anchor) assert.ok(rows.every((o) => o.itemIds.includes(anchor)));
  }
  const rows = outfitCandidates(layerCloset(), '일상·산책', undefined, 0, 36),
    layered = rows.find((o) => o.itemIds.length === 4)!,
    core = rows.find((o) => o.itemIds.length === 3)!;
  assert.ok(
    renderToStaticMarkup(<OutfitCollage outfit={layered} items={layerCloset()} />).includes(
      'piece-3',
    ),
  );
  assert.ok(
    renderToStaticMarkup(<OutfitCollage outfit={layered} items={layerCloset()} />).includes(
      '아우터',
    ),
  );
  assert.ok(
    !renderToStaticMarkup(<OutfitCollage outfit={core} items={layerCloset()} />).includes(
      'piece-3',
    ),
  );
});
test('purchase outer is an add-on slot; possible owned substitute replaces only that outer, without assumed weather', () => {
  const items = layerCloset().map(g=>g.category==='아우터'?{...g,type:'jacket' as const}:g),
    product = { ...items.find((g) => g.id === 'layer-outer-0')!, id: 'transient-layer' };
  const result = reviewPurchase(items, product);
  assert.ok(result.outfits.length > 0);
  assert.equal(result.history.positiveExactOutfits, 0);
  for (const row of result.outfits) {
    assert.equal(layers(row.outfit.itemIds, [...items, product]).length, 1);
    assert.ok(row.outfit.itemIds.includes(product.id));
    assert.deepEqual(
      row.replacement!.outfit.itemIds,
      row.outfit.itemIds.map((id) => (id === product.id ? 'layer-outer-0' : id)),
    );
  }
  const top = reviewPurchase(items, { ...items[0], id: 'transient-top' });
  assert.ok(top.outfits.every((row) => layers(row.outfit.itemIds).length === 0)); // current purchase v1 boundary, no optional owned-layer expansion.
});
