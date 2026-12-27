import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleGarments } from '../lib/seed';
import { outfitCandidates } from '../lib/outfit-evaluation';
import { outfitInputKey, retainedEvaluations } from '../lib/outfit-recovery';
import { OutfitRequestError } from '../lib/outfit-request-error';
import { withoutDisliked } from '../lib/personalization';
const items = sampleGarments().filter((g) => ['t004', 'b001', 's001', 's002'].includes(g.id));
const candidates = outfitCandidates(items, '일상·산책', 't004', 0, 36);
const key = outfitInputKey(items, '일상·산책', 't004', 0, []);
const evaluation = {
  protocol: 'outfit-v4-compare' as const,
  decision: 'recommend' as const,
  selectionRank: 1,
  visual: 'ordinary' as const,
  context: 'suitable' as const,
  reasons: [{ aspect: 'overall' as const, observation: '모의 분석' }],
  contextReason: '모의 일상',
  limitations: ['모의 응답'],
};
test('previous evaluation is only reusable for identical local inputs and currently eligible exact combinations', () => {
  const snapshot = {
    key,
    outfits: candidates.map((o, i) => ({
      ...o,
      evaluation: { ...evaluation, selectionRank: i + 1 },
    })),
  };
  const frozen = JSON.stringify(snapshot);
  assert.equal(retainedEvaluations(snapshot, key, candidates).length, 2);
  for (const changed of [
    outfitInputKey(items, '출근·등교', 't004', 0, []),
    outfitInputKey(items, '일상·산책', undefined, 0, []),
    outfitInputKey(items, '일상·산책', 't004', 36, []),
    outfitInputKey(items, '일상·산책', 't004', 0, ['미니멀']),
    outfitInputKey(
      items.map((g) => (g.id === 't004' ? { ...g, image: '/changed.jpg' } : g)),
      '일상·산책',
      't004',
      0,
      [],
    ),
    outfitInputKey(
      items.map((g) => (g.id === 's001' ? { ...g, excluded: true } : g)),
      '일상·산책',
      't004',
      0,
      [],
    ),
  ])
    assert.deepEqual(retainedEvaluations(snapshot, changed, candidates), []);
  const reduced = withoutDisliked(candidates, [
    { itemIds: candidates[0].itemIds, occasion: '일상·산책' },
  ]);
  assert.deepEqual(
    retainedEvaluations(snapshot, key, reduced).map((o) => o.id),
    [candidates[1].id],
  );
  assert.deepEqual(retainedEvaluations(snapshot, key, []), []);
  assert.deepEqual(retainedEvaluations(null, key, candidates), []);
  assert.deepEqual(
    retainedEvaluations(
      { key, outfits: [{ ...candidates[0], evaluation: undefined }] },
      key,
      candidates,
    ),
    [],
  );
  assert.equal(JSON.stringify(snapshot), frozen);
});

test('renewing a private photo signature preserves input identity; real image replacement/metadata/exclusions still invalidate',()=>{
 const cloud=items.map(g=>({...g,cloudImage:{id:'image-'+g.id,path:'owner/'+g.id+'.jpg',mime:'image/jpeg',size:1000},image:'https://example.supabase.co/storage/v1/object/sign/stylai-garments/owner/'+g.id+'.jpg?token=old'}));
 const identity=(values:typeof cloud)=>outfitInputKey(values,'일상·산책',undefined,2,[]);
 const baseline=identity(cloud);
 assert.equal(identity(cloud.map(g=>({...g,image:g.image.replace('token=old','token=renewed')}))),baseline);
 assert.equal(identity(cloud.map(g=>({...g}))),baseline);
 for(const replaced of [
  cloud.map((g,i)=>i?g:{...g,cloudImage:{...g.cloudImage,id:'new-image',path:'owner/new.jpg'},image:'https://example.supabase.co/storage/v1/object/sign/stylai-garments/owner/new.jpg?token=next'}),
  cloud.map((g,i)=>i?g:{...g,image:'data:image/jpeg;base64,REPLACED'}),
  cloud.map((g,i)=>i?g:{...g,color:'레드'}),
  cloud.map((g,i)=>i?g:{...g,excluded:true}),
  cloud.slice(1),
 ])assert.notEqual(identity(replaced),baseline);
});
