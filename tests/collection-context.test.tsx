import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionChoices, collectionWearLabel } from '../lib/collection-context';
import { collectionKey, type CollectionEntry } from '../lib/collections';
import { sparseCloset } from './fixtures/sparse-closet';
import { initialState } from '../lib/seed';
import type { WearRecord } from '../lib/types';
const record = (
  ids: string[],
  date: string,
  status: 'planned' | 'recorded' = 'recorded',
  id = 'real-fixture',
): WearRecord => ({ id, itemIds: ids, date, status, note: '' });
test('collection recency: exact yesterday, optional outer is different, two core slots, distinct days and calendar boundaries', async () => {
  const items = await sparseCloset(),
    ids = items.map((g) => g.id),
    outer = { ...items[0], id: 'outer', category: '아우터' as const };
  const label = (records: WearRecord[], today = '2026-12-13', target = ids) =>
    collectionWearLabel(target, [...items, outer], records, today);
  assert.equal(label([record(ids, '2026-12-12')]), '어제 입음');
  assert.equal(
    label([record([...ids].reverse(), '2026-12-12'), record(ids, '2026-12-12', 'recorded', 'dup')]),
    '어제 입음',
  );
  assert.equal(label([record([...ids, 'outer'], '2026-12-12')]), '최근 7일 입은 코디와 유사');
  assert.equal(
    label([record(ids, '2026-12-12')], '2026-12-13', [...ids, 'outer']),
    '최근 7일 입은 코디와 유사',
  );
  assert.equal(
    label([record([ids[0], ids[1], 'old-shoe'], '2026-12-07')]),
    '최근 7일 입은 코디와 유사',
  );
  assert.equal(label([record([ids[0], ids[1], 'old-shoe'], '2026-12-06')]), null);
  assert.equal(
    label([record([ids[0], ids[1], 'old-shoe'], '2026-12-13')]),
    '최근 7일 입은 코디와 유사',
  );
  assert.equal(label([record([ids[0], 'old-pants', 'old-shoe'], '2026-12-12')]), null);
  assert.equal(label([record(ids, '2026-12-31')], '2027-01-01'), '어제 입음');
  assert.equal(label([record(ids, '2028-02-29')], '2028-03-01'), '어제 입음');
  assert.equal(label([record(ids, '2026-02-30')], '2026-03-01'), null);
});
test('collection recency excludes planned/default demo/future/invalid and another scoped account; no exact older similarity', async () => {
  const items = await sparseCloset(),
    ids = items.map((g) => g.id);
  for (const records of [
    [record(ids, '2026-12-12', 'planned')],
    [record(ids, '2026-12-12', 'recorded', 'sample-record-1')],
    [record(ids, '2026-12-14')],
    [record(ids, 'bad')],
    [record(['other-a', 'other-b', 'other-c'], '2026-12-12')],
    [record(ids, '2026-12-10')],
  ])
    assert.equal(collectionWearLabel(ids, items, records, '2026-12-13'), null);
  assert.equal(collectionWearLabel(ids, items, [record(ids, '2026-12-12')], 'bad'), null);
});
test('collection manual shortlist: 0/1/2, context/layers, removed/excluded/exact dislike/held take precedence without score/history change', async () => {
  const items = await sparseCloset(),
    ids = items.map((g) => g.id),
    outer = { ...items[0], id: 'outer', category: '아우터' as const };
  const row = (itemIds = ids, occasion = '출근·등교'): CollectionEntry => ({
    key: collectionKey({ itemIds, occasion }),
    itemIds,
    occasion,
    title: '합성 코디',
    createdAt: '2026-12-13',
    unassessed: true,
  });
  const state = {
    ...initialState(),
    garments: [...items, outer],
    records: [],
    likes: [],
    evaluatedOutfits: [],
    dislikedOutfits: [],
  };
  const rows = [row(), row([...ids, 'outer'])];
  assert.equal(collectionChoices(rows, state, '', 'any').length, 0);
  assert.equal(collectionChoices(rows, state, '일상·산책', 'any').length, 0);
  assert.equal(collectionChoices(rows, state, '출근·등교', 'any').length, 2);
  assert.equal(collectionChoices(rows, state, '출근·등교', 'with').length, 1);
  assert.equal(collectionChoices(rows, state, '출근·등교', 'without').length, 1);
  assert.equal(
    collectionChoices(rows, { ...state, garments: items.slice(0, 2) }, '출근·등교', 'any').length,
    0,
  );
  assert.equal(
    collectionChoices(
      rows,
      { ...state, garments: state.garments.map((g) => ({ ...g, excluded: true })) },
      '출근·등교',
      'any',
    ).length,
    0,
  );
  assert.equal(
    collectionChoices(
      rows,
      { ...state, dislikedOutfits: [{ itemIds: ids, occasion: '출근·등교' }] },
      '출근·등교',
      'any',
    ).length,
    1,
  );
  assert.equal(
    collectionChoices(
      rows,
      { ...state, dislikedOutfits: [{ itemIds: ids, occasion: '일상·산책' }] },
      '출근·등교',
      'any',
    ).length,
    2,
  );
  const evaluation = {
    decision: 'hold' as const,
    visual: 'review' as const,
    context: 'uncertain' as const,
    reasons: [],
    contextReason: '',
    limitations: [],
  };
  assert.equal(
    collectionChoices(
      rows,
      { ...state, evaluatedOutfits: [{ id: 'held', ...row(), evaluation }] },
      '출근·등교',
      'any',
    ).length,
    1,
  );
  assert.deepEqual(state.records, []);
  assert.deepEqual(state.likes, []);
});

test('manual weather uses only actual outerwear membership before max-two cap; stable order and factual moved-up note', async () => {
  const { collectionContextChoices } = await import('../lib/collection-context');
  const items = await sparseCloset(),
    ids = items.map((g) => g.id),
    outer = { ...items[0], id: 'weather-outer', category: '아우터' as const },
    shoe = { ...items[2], id: 'weather-shoe' };
  const state = {
    ...initialState(),
    garments: [...items, outer, shoe],
    records: [],
    likes: [],
    evaluatedOutfits: [],
    dislikedOutfits: [],
  };
  const row = (itemIds: string[], title: string): CollectionEntry => ({
    key: collectionKey({ itemIds, occasion: '출근·등교' }),
    itemIds,
    occasion: '출근·등교',
    title,
    createdAt: '2026-12-13',
    unassessed: true,
  });
  const plain = row(ids, 'plain-first'),
    other = row([ids[0], ids[1], shoe.id], 'plain-second'),
    layered = row([...ids, outer.id], 'layered-third');
  const rows = [plain, other, layered],
    before = JSON.stringify({ rows, state });
  assert.deepEqual(
    collectionChoices(rows, state, '출근·등교', 'any').map((r) => r.title),
    ['plain-first', 'plain-second'],
  );
  const cold = collectionContextChoices(rows, state, '출근·등교', 'any', '쌀쌀함');
  assert.deepEqual(
    cold.rows.map((r) => r.title),
    ['layered-third', 'plain-first'],
  );
  assert.deepEqual(cold.movedUpKeys, [layered.key]);
  assert.equal(cold.missingPreferred, false);
  assert.match(cold.rule, /겉옷 포함/);
  const already = collectionContextChoices(
    [layered, plain, other],
    state,
    '출근·등교',
    'any',
    '쌀쌀함',
  );
  assert.deepEqual(already.movedUpKeys, []);
  const hot = collectionContextChoices([layered, plain, other], state, '출근·등교', 'any', '더움');
  assert.deepEqual(
    hot.rows.map((r) => r.title),
    ['plain-first', 'plain-second'],
  );
  assert.deepEqual(hot.movedUpKeys, [plain.key, other.key]);
  for (const weather of ['입력 안함', '맑음', '비'])
    assert.deepEqual(collectionChoices(rows, state, '출근·등교', 'any', weather), [plain, other]);
  assert.deepEqual(collectionChoices(rows, state, '약속·데이트', 'any', '쌀쌀함'), []);
  assert.equal(JSON.stringify({ rows, state }), before);
});
test('explicit layer preference overrides weather; no preferred outfit reports absence without adding/reviving excluded/held/disliked', async () => {
  const { collectionContextChoices } = await import('../lib/collection-context');
  const items = await sparseCloset(),
    ids = items.map((g) => g.id),
    outer = { ...items[0], id: 'outer', category: '아우터' as const };
  const state = {
    ...initialState(),
    garments: [...items, outer],
    records: [],
    likes: [],
    evaluatedOutfits: [],
    dislikedOutfits: [],
  };
  const row = (itemIds: string[]): CollectionEntry => ({
    key: collectionKey({ itemIds, occasion: '출근·등교' }),
    itemIds,
    occasion: '출근·등교',
    title: '합성 코디',
    createdAt: '2026-12-13',
    unassessed: true,
  });
  const plain = row(ids),
    layered = row([...ids, outer.id]);
  assert.deepEqual(collectionChoices([plain, layered], state, '출근·등교', 'with', '더움'), [
    layered,
  ]);
  assert.deepEqual(collectionChoices([plain, layered], state, '출근·등교', 'without', '쌀쌀함'), [
    plain,
  ]);
  const missing = collectionContextChoices([plain], state, '출근·등교', 'any', '쌀쌀함');
  assert.equal(missing.missingPreferred, true);
  assert.deepEqual(missing.rows, [plain]);
  assert.deepEqual(missing.movedUpKeys, []);
  const hotMissing = collectionContextChoices([layered], state, '출근·등교', 'any', '더움');
  assert.equal(hotMissing.missingPreferred, true);
  assert.deepEqual(hotMissing.rows, [layered]);
  assert.deepEqual(collectionChoices([plain], state, '출근·등교', 'with', '쌀쌀함'), []);
  const held = {
    id: 'held',
    ...layered,
    evaluation: {
      decision: 'hold' as const,
      visual: 'review' as const,
      context: 'uncertain' as const,
      reasons: [],
      contextReason: '',
      limitations: [],
    },
  };
  for (const changed of [
    { ...state, evaluatedOutfits: [held] },
    { ...state, dislikedOutfits: [{ itemIds: layered.itemIds, occasion: layered.occasion }] },
    {
      ...state,
      garments: state.garments.map((g) => (g.id === outer.id ? { ...g, excluded: true } : g)),
    },
    { ...state, garments: items },
  ]) {
    const result = collectionContextChoices(
      [plain, layered],
      changed,
      '출근·등교',
      'any',
      '쌀쌀함',
    );
    assert.equal(result.missingPreferred, true);
    assert.deepEqual(result.rows, [plain]);
  }
});
