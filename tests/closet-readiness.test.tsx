import test from 'node:test';
import assert from 'node:assert/strict';
import { closetReadiness } from '../lib/closet-readiness';
import { outfitCandidates } from '../lib/outfit-evaluation';
import { generateOutfits } from '../lib/wardrobe-logic';
import { sparseCloset } from './fixtures/sparse-closet';
test('synthetic owned sparse closet has one complete anchored candidate; missing slots and invalid anchors explain a concrete action', async () => {
  const owned = await sparseCloset(),
    anchor = owned[0].id;
  assert.ok(owned.every((g) => g.source === 'upload' && !/^[tbs]\d+$/.test(g.id)));
  assert.equal(closetReadiness(owned, anchor), null);
  const complete = outfitCandidates(owned, '출근·등교', anchor, 0, 36);
  assert.equal(complete.length, 1);
  assert.deepEqual(
    complete[0].itemIds,
    owned.map((g) => g.id),
  );
  assert.equal(generateOutfits(owned, '출근·등교', anchor).length, 1);
  for (const category of ['상의', '하의', '신발']) {
    const missing = owned.filter((g) => g.category !== category);
    const fixed = category === '상의' ? undefined : anchor;
    assert.equal(outfitCandidates(missing, '출근·등교', fixed).length, 0);
    assert.ok(closetReadiness(missing, fixed)?.message.includes(category));
  }
  const noShoe = owned.slice(0, 2);
  assert.equal(closetReadiness(noShoe, anchor)?.action, '신발 등록하기');
  const excluded = owned.map((g) => (g.category === '신발' ? { ...g, excluded: true } : g));
  assert.equal(outfitCandidates(excluded, '출근·등교', anchor).length, 0);
  assert.ok(closetReadiness(excluded, anchor)?.message.includes('신발 항목이 모두 추천 제외'));
  assert.equal(closetReadiness(excluded, anchor)?.href, '/wardrobe');
  assert.equal(closetReadiness(owned, 'deleted-anchor')?.action, '고정 해제하기');
  assert.equal(outfitCandidates(owned, '출근·등교', 'deleted-anchor').length, 0);
  const blocked = owned.map((g) => (g.id === anchor ? { ...g, excluded: true } : g));
  assert.equal(closetReadiness(blocked, anchor)?.href, '/wardrobe/' + anchor);
  assert.equal(outfitCandidates(blocked, '출근·등교', anchor).length, 0);
  const dress = {
    ...owned[0],
    id: 'own_dress',
    category: '원피스' as const,
    type: 'dress' as const,
  };
  assert.equal(closetReadiness([dress, owned[2]], dress.id), null);
  assert.equal(outfitCandidates([dress, owned[2]], '출근·등교', dress.id).length, 1);
});
