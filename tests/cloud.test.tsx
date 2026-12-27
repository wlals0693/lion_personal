import { setupCloudPlatform } from './fixtures/cloud-sql-platform';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { cloudSnapshot } from '../lib/cloud-mapping';
import { initialState, sampleGarments } from '../lib/seed';
import { emptyCloudState } from '../lib/cloud-wardrobe';

test('new cloud account starts without seeded history or likes', () => {
  const state = emptyCloudState();
  assert.deepEqual(state.records, []);
  assert.deepEqual(state.likes, []);
  assert.deepEqual(state.garments, []);
});

test('cloud snapshot omits image bytes and combines duplicate wear days', () => {
  const state = initialState();
  state.garments = sampleGarments().slice(0, 2);
  const itemIds = state.garments.map((g) => g.id);
  state.records = [
    { id: 'a', itemIds, date: '2026-12-01', status: 'planned', note: '' },
    {
      id: 'b',
      itemIds: [...itemIds].reverse(),
      date: '2026-12-01',
      status: 'recorded',
      note: 'worn',
    },
  ];
  const payload = cloudSnapshot(state);
  assert.equal(payload.records.length, 1);
  assert.equal(payload.records[0].status, 'recorded');
  assert.equal(payload.outfits.length, 1);
  assert.ok(!('image' in payload.garments[0]));
});

test('PostgreSQL migrations: atomic save, owner RLS, stale revision and deletion', async () => {
  const db = new PGlite();
  const a = '11111111-1111-4111-8111-111111111111',
    b = '22222222-2222-4222-8222-222222222222';
  try {
    await setupCloudPlatform(db,a,b);
    for (const file of [
      '202612010001_wardrobe.sql',
      '202612010002_save_wardrobe.sql',
      '202612120003_outfit_dislikes.sql',
      '202612120004_ai_request_allowance.sql',
      '202612130005_collections.sql',
    ])
      await db.exec(
        await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'),
      );
    await db.exec(
      `set role authenticated;select set_config('request.jwt.claim.sub','${a}',false);`,
    );
    const state = initialState();
    state.garments = sampleGarments()
      .slice(0, 2)
      .map((g, i) => ({
        ...g,
        cloudImage: {
          id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${i}`,
          path: `${a}/${g.id}/image.jpg`,
          mime: 'image/jpeg',
          size: 100,
        },
      }));
    state.likes = [];
    state.records = [];
    state.evaluatedOutfits = [];
    const payload = cloudSnapshot(state);
    const save = (revision: number, data: unknown = payload) =>
      db.query<{ revision: number }>(
        'select public.wardrobe_save_feedback($1,$2::jsonb) as revision',
        [revision, JSON.stringify(data)],
      );
    assert.equal((await save(0)).rows[0].revision, 1);
    assert.equal((await save(1)).rows[0].revision, 2);
    await assert.rejects(save(1), /WARDROBE_CONFLICT/);
    const ids = state.garments.map((g) => g.id);
    state.likes = ['outfit:' + ids.join(':')];
    state.records = [
      { id: 'record', itemIds: ids, date: '2026-12-01', status: 'planned', note: '' },
    ];
    assert.equal((await save(2, cloudSnapshot(state))).rows[0].revision, 3);
    assert.equal((await db.query('select * from public.wardrobe_feedback')).rows.length, 1);
    state.dislikedOutfits = [{ itemIds: [...ids].reverse(), occasion: '약속·데이트' }];
    await save(3, cloudSnapshot(state));
    assert.equal(
      (await db.query("select * from public.wardrobe_feedback where rating='dislike'")).rows.length,
      1,
    );
    assert.equal(
      (await db.query("select * from public.wardrobe_feedback where rating='like'")).rows.length,
      1,
    );
    await save(4, cloudSnapshot(state)); // survives another profile/record snapshot
    state.dislikedOutfits = [];
    await save(5, cloudSnapshot(state));
    assert.equal(
      (await db.query("select * from public.wardrobe_feedback where rating='dislike'")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select * from public.wardrobe_feedback where rating='like'")).rows.length,
      1,
    );
    await db.exec(`select set_config('request.jwt.claim.sub','${b}',false);`);
    assert.equal((await db.query('select * from public.wardrobe_garments')).rows.length, 0);
    await assert.rejects(
      db.query(
        'insert into public.wardrobe_garments(user_id,id,name,category) values($1,$2,$3,$4)',
        [a, 'evil', 'evil', '상의'],
      ),
      /row-level security/,
    );
    await db.exec(`select set_config('request.jwt.claim.sub','${a}',false);`);
    const bad = structuredClone(payload);
    bad.garments[0].cloudImage!.path = `${b}/image.jpg`;
    await assert.rejects(save(6, bad), /INVALID_IMAGE_PATH/);
    assert.equal(
      (
        await db.query<{ sync_revision: number }>(
          'select sync_revision from public.wardrobe_profiles',
        )
      ).rows[0].sync_revision,
      6,
    );
    state.garments = [];
    state.likes = [];
    state.records[0].itemIds = [];
    state.records[0].note = '옷 삭제 후에도 남길 메모';
    await save(6, cloudSnapshot(state));
    assert.equal(
      (await db.query<{ note: string }>('select note from public.wardrobe_wear_records')).rows[0]
        .note,
      '옷 삭제 후에도 남길 메모',
    );
    await save(7, { ...payload, garments: [], outfits: [], records: [], likedOutfitIds: [] });
    assert.equal((await db.query('select * from public.wardrobe_garments')).rows.length, 0);
    assert.equal((await db.query('select * from public.wardrobe_wear_records')).rows.length, 0);
    await db.exec('reset role;set role anon;');
    await assert.rejects(db.query('select * from public.wardrobe_garments'), /permission denied/);
  } finally {
    await db.close();
  }
});
