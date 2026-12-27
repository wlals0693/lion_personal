import test from 'node:test';
import assert from 'node:assert/strict';
import { refineExplanation } from '../lib/explanation-policy';
import type { OutfitEvaluation } from '../lib/types';
const facts = [
  { id: 'f1', itemId: 'top', aspect: 'color', fact: '브라운 상의' },
  { id: 'f2', itemId: 'shoes', aspect: 'color', fact: '브라운 신발' },
];
const reason: OutfitEvaluation['reasons'][number] = {
  aspect: 'color',
  observation: '상의와 신발의 브라운을 연결했어요.',
  itemIds: ['top', 'shoes'],
  effect: 'support',
};
test('explanations preserve visible relationships and reject unsupported or mismatched claims', () => {
  const safe = refineExplanation([reason], facts);
  assert.equal(safe.explanationStatus, 'available');
  assert.deepEqual(safe.reasons[0].evidenceIds, ['f1', 'f2']);
  assert.equal(
    refineExplanation([{ ...reason, observation: '보온성이 좋아 따뜻하고 편안해요.' }], facts)
      .explanationStatus,
    'withheld',
  );
  assert.equal(
    refineExplanation([{ ...reason, observation: 'x'.repeat(111) }], facts).reasons.length,
    0,
  );
  assert.equal(refineExplanation([{ ...reason, aspect: 'shape' }], facts).reasons.length, 0);
  assert.equal(refineExplanation([reason, reason], facts).reasons.length, 1);
  assert.equal(
    refineExplanation([reason], [facts[0], { ...facts[1], fact: '편안한 신발' }]).explanationStatus,
    'withheld',
  );
});
