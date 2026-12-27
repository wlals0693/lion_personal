import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCloudWardrobe } from '../lib/cloud-wardrobe';
const A = '11111111-1111-4111-8111-111111111111';
function latch() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}
test('cloud account load stops stale generation before creating signed URLs with another session', async () => {
  const oldFetch = globalThis.fetch,
    oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
    oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://account-test.invalid',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'SYNTHETIC_PUBLIC_ONLY',
  });
  const allReads = latch(),
    release = latch();
  let reads = 0,
    signed = 0,
    current = true;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://account-test.invalid');
    if (url.pathname.startsWith('/rest/v1/')) {
      reads++;
      if (reads === 7) allReads.release();
      const table = url.pathname.split('/').pop();
      let data: unknown = [];
      if (table === 'wardrobe_profiles')
        data = {
          nickname: 'A synthetic',
          styles: [],
          colors: [],
          region: '',
          onboarded: true,
          sync_revision: 1,
        };
      if (table === 'wardrobe_garments') {
        data = [{ id: 'A_synthetic', name: 'A synthetic shirt', category: '상의', type: 'shirt' }];
        await release.promise;
      }
      if (table === 'wardrobe_images')
        data = [
          {
            id: 'A_image',
            garment_id: 'A_synthetic',
            storage_path: A + '/synthetic.png',
            mime_type: 'image/png',
            byte_size: 12,
          },
        ];
      return Response.json(data);
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      signed++;
      return Response.json([
        {
          path: A + '/synthetic.png',
          signedURL: '/object/sign/stylai-garments/' + A + '/synthetic.png?token=SYNTHETIC',
        },
      ]);
    }
    throw Error('Unexpected mocked request');
  };
  try {
    const pending = loadCloudWardrobe(A, () => current);
    await allReads.promise;
    current = false;
    release.release();
    await assert.rejects(pending, /계정이 변경/);
    assert.equal(signed, 0);
    assert.equal(reads, 7);
    reads = 0;
    await assert.rejects(
      loadCloudWardrobe(A, () => false),
      /계정이 변경/,
    );
    assert.equal(reads, 0);
  } finally {
    release.release();
    globalThis.fetch = oldFetch;
    for (const [name, value] of [
      ['NEXT_PUBLIC_SUPABASE_URL', oldUrl],
      ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
  }
});
