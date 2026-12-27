// Offline-only release smoke: always disposable in-memory PostgreSQL (PGlite).
// No connection string/env/account/remote mode is accepted.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { collectionKey, type CollectionEntry } from '../lib/collections';
export async function runCollectionReleaseSmoke() {
  const db = new PGlite(),
    a = '11111111-1111-4111-8111-111111111111',
    b = '22222222-2222-4222-8222-222222222222';
  const migrations = [
    '202612010001_wardrobe.sql',
    '202612010002_save_wardrobe.sql',
    '202612120003_outfit_dislikes.sql',
    '202612120004_ai_request_allowance.sql',
    '202612130005_collections.sql',
  ];
  const role = async (id: string | null, which = 'authenticated') =>
    db.exec(
      `reset role;set role ${which};select set_config('request.jwt.claim.sub','${id || ''}',false);`,
    );
  const load = async (id: string) =>
    (
      await db.query<{ data: { revision: number; rows: CollectionEntry[] } }>(
        'select wardrobe_load_collections($1) data',
        [id],
      )
    ).rows[0].data;
  const save = async (id: string, rev: number, rows: CollectionEntry[]) =>
    (
      await db.query<{ rev: number }>('select wardrobe_save_collections($1,$2,$3::jsonb) rev', [
        id,
        rev,
        JSON.stringify(rows),
      ])
    ).rows[0].rev;
  const entry = (prefix: string, title = '합성 저장'): CollectionEntry => {
    const itemIds = ['top', 'bottom', 'shoe'].map((x) => prefix + '_' + x);
    return {
      key: collectionKey({ occasion: '등교', itemIds }),
      itemIds,
      occasion: '등교',
      title,
      createdAt: '2026-12-13',
      unassessed: true,
    };
  };
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant all on storage.objects to authenticated;create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;insert into auth.users values('${a}'),('${b}');`,
    );
    for (const file of migrations.slice(0, 4))
      await db.exec(
        await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'),
      );
    for (const [id, prefix] of [
      [a, 'A'],
      [b, 'B'],
    ]) {
      await role(id);
      await db.query(
        'insert into wardrobe_profiles(user_id,nickname,onboarded) values($1,$2,true)',
        [id, 'synthetic-' + prefix],
      );
      for (const [slot, category] of [
        ['top', '상의'],
        ['bottom', '하의'],
        ['shoe', '신발'],
      ])
        await db.query(
          "insert into wardrobe_garments(user_id,id,name,category,source) values($1,$2,$3,$4,'upload')",
          [id, prefix + '_' + slot, 'synthetic-' + slot, category],
        );
    }
    await db.exec('reset role');
    const before = JSON.stringify(
      (await db.query('select user_id,id,name,category from wardrobe_garments order by user_id,id'))
        .rows,
    );
    await db.exec(
      await readFile(new URL('../supabase/migrations/' + migrations[4], import.meta.url), 'utf8'),
    );
    assert.equal(
      JSON.stringify(
        (
          await db.query(
            'select user_id,id,name,category from wardrobe_garments order by user_id,id',
          )
        ).rows,
      ),
      before,
    );
    const perms = await db.query<{ ok: boolean }>(
      `select has_table_privilege('authenticated','wardrobe_collections','SELECT') and not has_table_privilege('authenticated','wardrobe_collections','INSERT,UPDATE,DELETE') and not has_function_privilege('anon','wardrobe_load_collections(uuid)','EXECUTE') and not has_function_privilege('anon','wardrobe_save_collections(uuid,integer,jsonb)','EXECUTE') as ok`,
    );
    assert.equal(perms.rows[0].ok, true);
    const functions = await db.query<{ prosecdef: boolean; proconfig: string[] }>(
      "select prosecdef,proconfig from pg_proc where proname in ('wardrobe_load_collections','wardrobe_save_collections')",
    );
    assert.equal(functions.rows.length, 2);
    for (const fn of functions.rows) {
      assert.equal(fn.prosecdef, true);
      assert.ok(fn.proconfig.some((x) => x === 'search_path=public, pg_temp'));
    }
    await role(a);
    assert.deepEqual(await load(a), { revision: 0, rows: [] });
    assert.equal(await save(a, 0, [entry('A')]), 1);
    const device1 = await load(a),
      device2 = await load(a);
    assert.equal(device1.revision, device2.revision);
    assert.equal(await save(a, device1.revision, [entry('A', 'device-one')]), 2);
    await assert.rejects(
      save(a, device2.revision, [entry('A', 'device-two')]),
      /COLLECTION_CONFLICT/,
    );
    assert.equal(await save(a, 1, [entry('A', 'device-one')]), 2); // lost ACK, exact same intent
    await assert.rejects(save(a, 2, [entry('A', 'device-one'), entry('B')]), /COLLECTION_ITEMS/);
    assert.equal((await load(a)).rows[0].title, 'device-one');
    assert.equal((await load(a)).revision, 2);
    await role(b);
    assert.deepEqual(await load(b), { revision: 0, rows: [] });
    assert.equal(await save(b, 0, [entry('B')]), 1);
    assert.equal((await db.query('select key from wardrobe_collections')).rows.length, 1);
    await assert.rejects(load(a), /COLLECTION_OWNER/);
    await assert.rejects(save(a, 2, []), /COLLECTION_OWNER/);
    for (const sql of [
      'delete from wardrobe_collections',
      "update wardrobe_collections set title='x'",
      'insert into wardrobe_collections select * from wardrobe_collections',
      'update wardrobe_collection_versions set revision=99',
    ])
      await assert.rejects(db.exec(sql), /permission denied/);
    await role(null);
    await assert.rejects(load(a), /COLLECTION_OWNER/);
    await role(null, 'anon');
    await assert.rejects(load(a), /permission denied/);
    await role(a);
    assert.equal((await load(a)).rows[0].title, 'device-one');
    assert.equal(await save(a, 2, []), 3);
    assert.equal(await save(a, 2, []), 3);
    await role(b);
    assert.equal((await load(b)).rows.length, 1);
    return {
      mode: 'disposable PGlite PostgreSQL; auth/storage infrastructure stubbed; no Supabase platform/network',
      migrations,
      existingSyntheticGarmentsPreserved: 6,
      ownerCrudBoundary: true,
      anonymousDenied: true,
      loggedOutAuthenticatedDenied: true,
      crossAccountDenied: true,
      directMutationDenied: true,
      twoDeviceStaleConflict: true,
      lostAckIdempotent: true,
      invalidBatchAtomic: true,
      removeAndRetry: true,
      remoteCalls: 0,
    };
  } finally {
    await db.close();
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if(process.argv.length>2)throw Error('Offline smoke accepts no connection/live arguments');
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('NETWORK_FORBIDDEN');
  };
  try {
    const report = await runCollectionReleaseSmoke();
    await mkdir('test-results', { recursive: true });
    await writeFile('test-results/batch41-collection-smoke.json', JSON.stringify(report, null, 2));
    console.log(
      'PASS: disposable PostgreSQL collection migration/privilege/owner/device/conflict/retry smoke; no remote calls',
    );
  } finally {
    globalThis.fetch = original;
  }
}
