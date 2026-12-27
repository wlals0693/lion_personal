import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prioritizeOutfits,
  withoutDisliked,
  feedbackKey,
  personalizationScore,
  personalizationPromotion,
  activityRecords,
  recordedActivity,
} from '../lib/personalization';
import { initialState, demoState } from '../lib/seed';
import { cloudSnapshot } from '../lib/cloud-mapping';
import type { Outfit, WearRecord } from '../lib/types';

const a: Outfit = { id: 'a', itemIds: ['shirt', 'jeans', 'boots'], occasion: 'day', title: 'A' };
const b: Outfit = { ...a, id: 'b', itemIds: ['shirt', 'jeans', 'sneakers'] };
const c: Outfit = { ...a, id: 'c', itemIds: ['coat', 'jeans', 'boots'] };
const wear = (outfit: Outfit, date: string, status: WearRecord['status']): WearRecord => ({
  id: date,
  itemIds: [...outfit.itemIds].reverse(),
  date,
  status,
  note: '',
});

test('normal initialization has no activity; identified imported defaults are excluded without rewriting saved data or genuine likes', () => {
  assert.deepEqual(initialState().records, []);
  assert.deepEqual(initialState().likes, []);
  const demo = demoState();
  assert.equal(demo.records.length, 2);
  const white = { ...a, id: 'outfit:t004:b001:s002', itemIds: ['t004', 'b001', 's002'] };
  const brown = { ...b, id: 'outfit:t004:b001:s001', itemIds: ['t004', 'b001', 's001'] };
  const sample = { ...wear(brown, '2026-12-01', 'recorded'), id: 'sample-record-1' };
  const snapshot = JSON.stringify(sample);
  assert.deepEqual(prioritizeOutfits([white, brown], [], [sample]), [white, brown]);
  assert.equal(personalizationScore(brown, [], [sample]).wear, 0);
  assert.equal(personalizationScore(brown, [], [sample], 'demo').wear, 30);
  assert.deepEqual(prioritizeOutfits([white, brown], [], [sample], [], 'demo'), [brown, white]);
  assert.equal(JSON.stringify(sample), snapshot);
  assert.deepEqual(activityRecords([sample]), []);
  assert.deepEqual(recordedActivity([sample]), []);
  const genuine = { ...sample, id: 'wear-user-saved', note: '예시라는 단어를 직접 쓴 진짜 메모' };
  assert.equal(personalizationScore(brown, [brown.id], [genuine]).total, 70);
  assert.deepEqual(prioritizeOutfits([white, brown], [brown.id], []), [brown, white]);
  const saved = [
    genuine,
    { ...genuine, id: 'day2', date: '2026-12-02' },
    { ...genuine, id: 'dup' },
    sample,
    wear(brown, '2026-12-03', 'planned'),
  ];
  assert.deepEqual(prioritizeOutfits([white, brown], [white.id], saved), [brown, white]);
  assert.equal(personalizationScore(brown, [], saved).wear, 60);
  assert.equal(recordedActivity(saved).length, 2);
  const exported = cloudSnapshot({ ...demo, records: [sample], likes: [] });
  assert.equal(exported.records[0].id, 'sample-record-1');
  assert.equal(personalizationScore(brown, [], exported.records).total, 0);
});

test('promotion explanation requires a real upward difference from unique valid AI order and saved actual signals', () => {
  const first = {
    ...a,
    evaluation: {
      protocol: 'outfit-v4-compare',
      decision: 'recommend',
      context: 'suitable',
      selectionRank: 1,
    },
  } as Outfit;
  const second = { ...b, evaluation: { ...first.evaluation, selectionRank: 2 } } as Outfit;
  const base = [first, second];
  const note = (likes: string[], records: WearRecord[]) =>
    personalizationPromotion(second, base, prioritizeOutfits(base, likes, records), likes, records);
  assert.equal(note([], []), null);
  assert.equal(note([], [wear(second, '2026-12-01', 'planned')]), null);
  assert.ok(note(['b'], [])?.includes('좋아요'));
  const actual = wear(second, '2026-12-01', 'recorded');
  assert.ok(note([], [actual, actual])?.includes('실제로 입은 기록'));
  assert.ok(!note([], [actual])?.includes('좋아요'));
  assert.ok(note(['b'], [actual])?.includes('실제로 입은 기록과 좋아요'));
  assert.equal(note([], [{ ...actual, id: 'sample-record-1' }]), null);
  assert.equal(note([], [{ ...actual, id: '' }]), null);
  assert.equal(
    personalizationPromotion(
      first,
      base,
      prioritizeOutfits(base, ['a'], [wear(first, '2026-12-01', 'recorded')]),
      ['a'],
      [],
    ),
    null,
  );
  assert.equal(personalizationPromotion(second, base, base, ['b'], []), null);
  assert.equal(
    personalizationPromotion(
      second,
      [first, { ...second, evaluation: { ...second.evaluation!, selectionRank: 1 } }],
      [second, first],
      ['b'],
      [],
    ),
    null,
  );
  assert.equal(
    personalizationPromotion(
      second,
      [first, { ...second, evaluation: { ...second.evaluation!, decision: 'hold' } }],
      [second, first],
      ['b'],
      [],
    ),
    null,
  );
  assert.equal(note([], []), null); // undo restores AI order, no reason remains
});

test('dislike excludes only exact combination and occasion; undo preserves other signals', () => {
  const other = { ...a, id: 'other-day', occasion: 'date' };
  const dislike = { itemIds: [...a.itemIds].reverse(), occasion: a.occasion };
  assert.equal(feedbackKey(a), feedbackKey(dislike));
  assert.deepEqual(withoutDisliked([a, b, c, other], [dislike]), [b, c, other]);
  assert.deepEqual(
    prioritizeOutfits(withoutDisliked([a, b, c], []), ['a'], [wear(c, '2026-12-01', 'recorded')]),
    [a, c, b],
  );
});

test('explicit likes reorder candidates without changing their membership', () => {
  assert.deepEqual(prioritizeOutfits([a, b, c], ['c'], []), [c, a, b]);
  assert.deepEqual(prioritizeOutfits([a, b, c], [], []), [a, b, c]);
});
test('only actual wear counts, is independent of item order and dedupes the day', () => {
  assert.deepEqual(prioritizeOutfits([a, b, c], [], [wear(c, '2026-12-01', 'planned')]), [a, b, c]);
  assert.deepEqual(
    prioritizeOutfits(
      [a, b, c],
      [],
      [
        wear(b, '2026-12-01', 'recorded'),
        wear(c, '2026-12-01', 'recorded'),
        wear(c, '2026-12-01', 'recorded'),
      ],
    ),
    [b, c, a],
  );
});
test('60/40 gives capped actual wear priority over like, without unbounded repetition', () => {
  const history = ['2026-12-01', '2026-12-02', '2026-12-03'].map((date) =>
    wear(a, date, 'recorded'),
  );
  assert.deepEqual(prioritizeOutfits([a, b, c], ['b'], history), [a, b, c]);
  assert.deepEqual(prioritizeOutfits([a, b, c], [], history), [a, b, c]);
  assert.deepEqual(personalizationScore(a, ['a'], history), {
    wear: 60,
    like: 40,
    total: 100,
    days: 2,
  });
  assert.equal(personalizationScore(a, [], [...history, ...history]).total, 60);
  assert.equal(personalizationScore(a, [], [history[0], history[0]]).total, 30);
  assert.equal(personalizationScore(a, [], [wear(a, '2026-12-01', 'planned')]).total, 0);
  assert.deepEqual(prioritizeOutfits([a, b], ['b'], [history[0]]), [b, a]);
});

test('same wardrobe before/after is reproducible and dislike/AI hold outrank 100 points', () => {
  const history = ['2026-12-01', '2026-12-02'].map((date) => wear(a, date, 'recorded'));
  const previous = [...[a, b, c]].sort(
    (x, y) =>
      (y.id === 'b' ? 3 : 0) +
      (y.id === 'a' ? 2 : 0) -
      ((x.id === 'b' ? 3 : 0) + (x.id === 'a' ? 2 : 0)),
  );
  assert.deepEqual(previous, [b, a, c]);
  assert.deepEqual(prioritizeOutfits([a, b, c], ['b'], history), [a, b, c]);
  assert.deepEqual(
    prioritizeOutfits([a, b, c], ['a'], history, [{ itemIds: a.itemIds, occasion: a.occasion }]),
    [b, c],
  );
  const held = {
    ...a,
    evaluation: { decision: 'hold', context: 'suitable' } as Outfit['evaluation'],
  };
  assert.deepEqual(prioritizeOutfits([held, b], ['a'], history), [b, held]);
});
