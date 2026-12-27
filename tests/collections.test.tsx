import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectionKey,
  collectionStorageKey,
  ownedCollectionEligible,
  parseCollections,
} from '../lib/collections';
import { productLinkNotice } from '../lib/product-link';
import { presentationCase } from './fixtures/comparison-presentation';
test('collections have separate account namespaces and do not use likes/wear semantics or photo persistence', () => {
  const c = presentationCase('school'),
    o = c.outfits[0];
  assert.ok(ownedCollectionEligible(o, c.items));
  const entry = {
    key: collectionKey(o),
    title: '합성 저장',
    itemIds: o.itemIds,
    occasion: o.occasion,
    createdAt: '2026-12-13',
    unassessed: true,
  };
  const raw = JSON.stringify({ version: 1, rows: [entry] });
  assert.deepEqual(parseCollections(raw), [entry]);
  assert.ok(!raw.includes('image'));
  assert.notEqual(collectionStorageKey('account:A'), collectionStorageKey('account:B'));
  assert.notEqual(collectionStorageKey('local'), collectionStorageKey('account:A'));
  assert.equal(
    ownedCollectionEligible(
      o,
      c.items.filter((g) => g.id !== o.itemIds[0]),
    ),
    false,
  );
  assert.equal(
    ownedCollectionEligible(
      o,
      c.items.map((g) => ({ ...g, excluded: g.id === o.itemIds[0] })),
    ),
    false,
  );
  assert.equal(
    ownedCollectionEligible(
      { ...o, evaluation: { decision: 'hold', context: 'suitable' } as never },
      c.items,
    ),
    false,
  );
  assert.throws(
    () => parseCollections(JSON.stringify({ version: 1, rows: [{ ...entry, key: 'forged' }] })),
    /INVALID/,
  );
});
test('unsupported product URLs never get an adapter or network request', () => {
  for (const url of [
    'https://shop.example/product/1',
    'https://127.0.0.1/x',
    'https://10.0.0.1/x',
    'http://localhost/x',
    'https://name:password@shop.example/x',
    'file:///a',
  ])
    assert.ok(productLinkNotice(url).includes('캡처'));
});

test('new collection names use numbered outfits without changing existing or custom titles', async()=>{
 const {nextCollectionTitle}=await import('../lib/collections');
 const rows=[{title:'추천 코디'},{title:'내가 정한 이름'},{title:'코디 1'},{title:'코디 4'}];
 const before=JSON.stringify(rows);
 assert.equal(nextCollectionTitle([]),'코디 1');assert.equal(nextCollectionTitle(rows),'코디 5');
 assert.equal(nextCollectionTitle([{title:'추천 코디'},{title:'내 주말 코디'},{title:'수동 코디'}]),'코디 4');
 assert.equal(nextCollectionTitle([{title:'코디 1'},{title:'내 코디'},{title:'기존 코디'}]),'코디 4');
 assert.equal(nextCollectionTitle([{title:'코디 99'}]),'코디 100');
 assert.equal(JSON.stringify(rows),before);
});
