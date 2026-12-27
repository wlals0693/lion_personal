import test from 'node:test';
import assert from 'node:assert/strict';
import { runCollectionReleaseSmoke } from '../scripts/collection-release-smoke';
test('independent full migration release smoke preserves existing rows and verifies owner/anonymous/device/atomic boundaries', async () => {
  const result = await runCollectionReleaseSmoke();
  assert.equal(result.remoteCalls, 0);
  assert.equal(result.existingSyntheticGarmentsPreserved, 6);
  assert.equal(result.migrations.length, 5);
  assert.equal(result.twoDeviceStaleConflict, true);
});
