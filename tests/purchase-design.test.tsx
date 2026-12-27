import test from 'node:test';
import assert from 'node:assert/strict';
import {
  designAssessment,
  comparePurchaseDesign,
  rankDesignVariants,
} from '../lib/purchase-design';
import { reviewPurchase } from '../lib/purchase-review';
import { collectionContextChoices } from '../lib/collection-context';
import { collectionKey } from '../lib/collections';
import { initialState } from '../lib/seed';
import type { Garment, Outfit } from '../lib/types';
const g = (id: string, category: Garment['category'], color: string): Garment => ({
  id,
  category,
  color,
  name: '합성 ' + id,
  style: '클래식',
  reviewed: true,
  image: 'data:image/png;base64,',
  source: 'upload',
  excluded: false,
  createdAt: '2026-12-14',
});
const white = g('owned-white', '상의', '화이트'),
  black = g('purchase-black', '상의', '블랙'),
  pants = g('fixed-pants', '하의', '블랙'),
  shoes = g('fixed-shoes', '신발', '블랙'),
  items = [white, black, pants, shoes];
const o = (top: Garment): Outfit => ({
  id: top.id,
  itemIds: [top.id, pants.id, shoes.id],
  occasion: '일상·산책',
  title: top.name,
});
test('controlled same-base purchase: observed repetition/black-white contrast map to reviewed paragraphs; default has no forced winner', () => {
  const result = comparePurchaseDesign(o(black), black, white, [white, pants, shoes], 'none')!;
  assert.deepEqual(result.fixedIds, [pants.id, shoes.id]);
  assert.deepEqual(result.now.itemIds, [white.id, pants.id, shoes.id]);
  assert.equal(result.verdict, 'both');
  assert.equal(result.currentFacts[0].kind, 'emphasis');
  assert.match(result.currentFacts[0].source.url, /fitnyc\.edu/);
  assert.match(result.currentFacts[0].source.locator, /p\.4.*Emphasis/);
  assert.equal(result.purchaseFacts[0].kind, 'rhythm');
  assert.match(result.purchaseFacts[0].source.url, /extension\.usu\.edu/);
  assert.match(result.purchaseFacts[0].source.locator, /third paragraph/);
  assert.equal(
    comparePurchaseDesign(o(black), black, white, [white, pants, shoes], 'repeat')!.verdict,
    'purchase',
  );
  assert.equal(
    comparePurchaseDesign(o(black), black, white, [white, pants, shoes], 'contrast')!.verdict,
    'owned',
  );
});
test('source withdrawal, unknown/unconfirmed colours and changed observations withdraw confidence or change conditional choice', () => {
  const enabled = rankDesignVariants([o(white), o(black)], items, 'repeat');
  assert.equal(enabled.rows[0].id, black.id);
  assert.deepEqual(
    enabled.promoted.map((x) => x.id),
    [black.id],
  );
  const disabled = rankDesignVariants([o(white), o(black)], items, 'repeat', []);
  assert.equal(disabled.rows[0].id, white.id);
  assert.deepEqual(disabled.promoted, []);
  const withdrawn = comparePurchaseDesign(
    o(black),
    black,
    white,
    [white, pants, shoes],
    'repeat',
    [],
  )!;
  assert.equal(withdrawn.verdict, 'insufficient');
  assert.deepEqual(withdrawn.currentFacts, []);
  assert.deepEqual(withdrawn.purchaseFacts, []);
  const unknown = { ...shoes, color: '잘 모르겠어요' };
  assert.deepEqual(designAssessment(o(black), [white, black, pants, unknown]).facts, []);
  assert.deepEqual(
    rankDesignVariants([o(white), o(black)], [white, black, pants, unknown], 'repeat').promoted,
    [],
  );
  const unreviewed = { ...shoes, reviewed: false };
  assert.equal(
    comparePurchaseDesign(o(black), black, white, [white, pants, unreviewed], 'repeat')!.verdict,
    'insufficient',
  );
  const lightPants = { ...pants, color: '화이트' },
    lightShoes = { ...shoes, color: '화이트' };
  assert.equal(
    comparePurchaseDesign(o(black), black, white, [white, lightPants, lightShoes], 'repeat')!
      .verdict,
    'owned',
  );
  const sameColour = { ...white, color: '블랙' };
  assert.equal(
    comparePurchaseDesign(o(black), black, sameColour, [sameColour, pants, shoes], 'repeat')!
      .verdict,
    'both',
  );
});
test('purchase pool choice uses sources before cap without changing structural counts; collection exact rejection/weather/unknown/ties stay prior', () => {
  const whitePants = { ...pants, id: 'white-pants', color: '화이트' };
  const baseline = reviewPurchase([white, pants, whitePants, shoes], black, [], [], {
      designGoal: 'contrast',
      principles: [],
    }),
    grounded = reviewPurchase([white, pants, whitePants, shoes], black, [], [], {
      designGoal: 'contrast',
    });
  assert.equal(baseline.generated, grounded.generated);
  assert.equal(baseline.outfits[0].outfit.itemIds[1], pants.id);
  assert.equal(grounded.outfits[0].outfit.itemIds[1], whitePants.id);
  assert.equal(grounded.outfits[0].designEffect, null); // Already first under the default grounded selector; do not invent goal causality.
  assert.ok(grounded.outfits[0].selectionReasons.some(r=>r.source?.id==='fit-emphasis'));
  assert.equal(grounded.outfits[0].designFacts[0].kind, 'emphasis');
  assert.equal(baseline.outfits[0].designEffect, null);
  const rows = [white, black].map((top) => ({
      ...o(top),
      key: collectionKey(o(top)),
      createdAt: '2026-12-14',
      unassessed: true,
    })),
    state = {
      ...initialState(),
      garments: items,
      likes: [],
      records: [],
      evaluatedOutfits: [],
      dislikedOutfits: [],
    };
  const selected = collectionContextChoices(rows, state, '일상·산책', 'any', '입력 안함', {
    designGoal: 'repeat',
  });
  assert.equal(selected.rows[0].itemIds[0], black.id);
  assert.deepEqual(selected.movedUpKeys, []);
  assert.deepEqual(selected.designPromotedKeys, [rows[1].key]);
  assert.equal(selected.designFacts[rows[1].key][0].kind, 'rhythm');
  const blocked = collectionContextChoices(
    rows,
    { ...state, dislikedOutfits: [{ itemIds: o(black).itemIds, occasion: '일상·산책' }] },
    '일상·산책',
    'any',
    '입력 안함',
    { designGoal: 'repeat' },
  );
  assert.equal(blocked.rows.length, 1);
  assert.equal(blocked.rows[0].itemIds[0], white.id);
  assert.deepEqual(blocked.designPromotedKeys, []);
  const held = {
    ...o(black),
    evaluation: {
      decision: 'hold' as const,
      context: 'uncertain' as const,
      visual: 'review' as const,
      reasons: [],
      contextReason: '',
      limitations: [],
    },
  };
  assert.equal(
    collectionContextChoices(
      rows,
      { ...state, evaluatedOutfits: [held] },
      '일상·산책',
      'any',
      '입력 안함',
      { designGoal: 'repeat' },
    ).rows.length,
    1,
  );
  const outer = g('outer', '아우터', '블랙'),
    layered = {
      ...rows[0],
      key: collectionKey({ itemIds: [...rows[0].itemIds, outer.id], occasion: '일상·산책' }),
      itemIds: [...rows[0].itemIds, outer.id],
    };
  assert.equal(
    collectionContextChoices(
      [...rows, layered],
      { ...state, garments: [...items, outer] },
      '일상·산책',
      'any',
      '쌀쌀함',
      { designGoal: 'repeat' },
    ).rows[0].key,
    layered.key,
  );
});
test('purchase candidate identity remains unique for colon-containing legitimate item IDs', () => {
  const review = reviewPurchase(
    [
      g('b:c', '하의', '블랙'),
      g('b', '하의', '블랙'),
      g('d', '신발', '블랙'),
      g('c:d', '신발', '블랙'),
    ],
    black,
  );
  assert.equal(review.generated, 4);
  assert.equal(new Set(review.outfits.map((r) => r.outfit.id)).size, 4);
  assert.equal(new Set(review.outfits.map((r) => JSON.stringify(r.outfit.itemIds))).size, 4);
});
