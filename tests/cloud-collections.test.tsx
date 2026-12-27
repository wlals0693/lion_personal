import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import {
  CollectionSync,
  collectionPendingKey,
  type CollectionSnapshot,
} from '../lib/collection-sync';
import { collectionKey, type CollectionEntry } from '../lib/collections';
const A = '11111111-1111-4111-8111-111111111111',
  B = '22222222-2222-4222-8222-222222222222';
const entry = (shoe = 'shoe'): CollectionEntry => ({
  key: collectionKey({ occasion: '등교', itemIds: ['top', 'pants', shoe] }),
  title: '합성 코디',
  occasion: '등교',
  itemIds: ['top', 'pants', shoe],
  createdAt: '2026-12-13',
  unassessed: true,
});
const memory = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
};
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
test('collection SQL: owner CRUD boundary, atomic revision, idempotent retry, invalid references and orphan retention', async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;insert into auth.users values('${A}'),('${B}');create table public.wardrobe_garments(user_id uuid,id text,category text,excluded boolean default false,primary key(user_id,id));insert into wardrobe_garments values('${A}','top','상의',false),('${A}','pants','하의',false),('${A}','shoe','신발',false),('${A}','other','신발',false),('${B}','foreign','신발',false);`,
    );
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/202612130005_collections.sql', import.meta.url),
        'utf8',
      ),
    );
    const auth = async (id: string) =>
      db.exec(
        `reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);`,
      );
    const save = async (id: string, rev: number, rows: CollectionEntry[]) =>
      (
        await db.query<{ rev: number }>(
          'select public.wardrobe_save_collections($1,$2,$3::jsonb) rev',
          [id, rev, JSON.stringify(rows)],
        )
      ).rows[0].rev;
    const load = async (id: string) =>
      (
        await db.query<{ data: CollectionSnapshot }>(
          'select public.wardrobe_load_collections($1) data',
          [id],
        )
      ).rows[0].data;
    await auth(A);
    assert.deepEqual(await load(A), { revision: 0, rows: [] });
    assert.equal(await save(A, 0, [entry()]), 1);
    assert.equal(await save(A, 0, [entry()]), 1);
    await assert.rejects(save(A, 0, []), /COLLECTION_CONFLICT/);
    await assert.rejects(save(B, 0, [entry()]), /COLLECTION_OWNER/);
    await assert.rejects(save(A, 1, [entry('foreign')]), /COLLECTION_ITEMS/);
    await assert.rejects(save(A, 1, [entry(), entry()]), /COLLECTION_INVALID/);
    await assert.rejects(save(A,1,[entry(),{...entry(),key:JSON.stringify(JSON.parse(entry().key),null,1)}]),/COLLECTION_INVALID/);
    await assert.rejects(save(A, 1, [{ ...entry(), key: '["bad",[]]' }]), /COLLECTION_INVALID/);
    assert.equal((await load(A)).revision, 1);
    for (const sql of [
      'insert into wardrobe_collections select * from wardrobe_collections',
      "update wardrobe_collections set title='bad'",
      'delete from wardrobe_collections',
    ])
      await assert.rejects(db.exec(sql), /permission denied/);
    await auth(B);
    assert.equal((await db.query('select * from wardrobe_collections')).rows.length, 0);
    assert.deepEqual(await load(B), { revision: 0, rows: [] });
    await assert.rejects(load(A), /COLLECTION_OWNER/);
    await db.exec(
      'reset role;grant insert,update,delete on wardrobe_collections to authenticated;',
    );
    await auth(B);
    await assert.rejects(
      db.query(
        `insert into wardrobe_collections values($1,$2,'x','등교',array['top','pants','shoe'],'2026-12-13',true,0)`,
        [A, entry().key],
      ),
      /row-level security/,
    );
    assert.equal(
      (
        await db.query(
          "update wardrobe_collections set title='foreign' where user_id=$1 returning key",
          [A],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (await db.query('delete from wardrobe_collections where user_id=$1 returning key', [A])).rows
        .length,
      0,
    );
    await db.exec(
      'reset role;revoke insert,update,delete on wardrobe_collections from authenticated;',
    );

    await db.exec('reset role;set role anon;');
    await assert.rejects(load(A), /permission denied/);
    await db.exec(`reset role;delete from wardrobe_garments where user_id='${A}' and id='top';`);
    await auth(A);
    assert.equal((await load(A)).rows.length, 1);
    // Existing broken collection survives adding a separate valid row only after garment restored.
    assert.equal(await save(A, 1, [entry()]), 1);
    assert.equal(await save(A, 1, []), 2);
    assert.equal(await save(A, 1, []), 2);
    await assert.rejects(save(A, 2, [entry()]), /COLLECTION_ITEMS/);
    const policies = await db.query(
      "select policyname from pg_policies where tablename='wardrobe_collections'",
    );
    assert.equal(policies.rows.length, 4);
  } finally {
    await db.close();
  }
});
test('collection sync: failure is not saved, durable pending reload/manual retry and idempotent lost ACK', async () => {
  const storage = memory();
  let server: CollectionSnapshot = { rows: [], revision: 0 },
    calls = 0,
    fail = true;
  const transport = {
    load: async () => structuredClone(server),
    save: async (_o: string, revision: number, rows: CollectionEntry[]) => {
      calls++;
      if (fail) throw Error();
      if (JSON.stringify(rows) !== JSON.stringify(server.rows)) {
        assert.equal(revision, server.revision);
        server = { rows, revision: server.revision + 1 };
      }
      return server.revision;
    },
  };
  const s = new CollectionSync(A, transport, storage);
  await s.load();
  await s.write([entry()]);
  assert.equal(s.value.rows.length, 0);
  assert.equal(s.value.pending, true);
  assert.equal(calls, 1);
  s.close();
  const restored = new CollectionSync(A, transport, storage);
  await restored.load();
  assert.equal(calls, 1);
  assert.equal(restored.value.pending, true);
  fail = false;
  await restored.retry();
  assert.equal(restored.value.rows.length, 1);
  assert.equal(storage.getItem(collectionPendingKey(A)), null);
  // Snapshot committed but response lost. Reload must retain old expected revision and retry safely.
  storage.setItem(collectionPendingKey(A), JSON.stringify({ rows: [entry()], revision: 0 }));
  const ack = new CollectionSync(A, transport, storage);
  await ack.load();
  await ack.retry();
  assert.equal(server.revision, 1);
  assert.equal(ack.value.pending, false);
  await ack.write([]);
  assert.equal(server.rows.length, 0);
});
test('collection sync: late A load/save cannot populate B; legacy keys untouched; conflicts preserve recovery', async () => {
  const storage = memory(),
    wait = deferred<CollectionSnapshot>(),
    saved = deferred<number>();
  storage.setItem('stylai-collections:v1:local', 'legacy-local');
  storage.setItem('stylai-collections:v1:account%3AA', 'legacy-A');
  const a = new CollectionSync(A, { load: () => wait.promise, save: () => saved.promise }, storage);
  const loading = a.load();
  a.close();
  const b = new CollectionSync(
    B,
    { load: async () => ({ rows: [], revision: 0 }), save: async () => 1 },
    storage,
  );
  await b.load();
  wait.resolve({ rows: [entry()], revision: 1 });
  await loading;
  assert.equal(a.value.rows.length, 0);
  assert.equal(b.value.rows.length, 0);
  const old = new CollectionSync(
    A,
    { load: async () => ({ rows: [], revision: 0 }), save: () => saved.promise },
    storage,
  );
  await old.load();
  const writing = old.write([entry()]);
  old.close();
  saved.resolve(1);
  await writing;
  assert.ok(storage.getItem(collectionPendingKey(A)));
  assert.equal(b.value.rows.length, 0);
  const conflict = new CollectionSync(
    A,
    {
      load: async () => ({ rows: [], revision: 2 }),
      save: async () => {
        throw Error('COLLECTION_CONFLICT');
      },
    },
    storage,
  );
  await conflict.load();
  await conflict.retry();
  assert.match(conflict.value.error, /다른 세션/);
  await conflict.keepServer();
  assert.equal(conflict.value.rows.length, 0);
  assert.equal(conflict.value.pending, false);
  assert.equal([...storage.map.keys()].filter((k) => k.includes(':recovery:')).length, 1);
  assert.equal(storage.getItem('stylai-collections:v1:local'), 'legacy-local');
  assert.equal(storage.getItem('stylai-collections:v1:account%3AA'), 'legacy-A');
});
test('collection sync: unreadable/corrupt cache and failed recovery block destructive mutation', async () => {
  const storage = memory();
  storage.setItem(collectionPendingKey(A), 'broken');
  let calls = 0;
  const s = new CollectionSync(
    A,
    {
      load: async () => {
        calls++;
        return { rows: [], revision: 0 };
      },
      save: async () => {
        calls++;
        return 1;
      },
    },
    storage,
  );
  await s.load();
  assert.equal(calls, 0);
  assert.equal(s.value.loaded, false);
  await assert.rejects(s.write([entry()]));
  assert.equal(storage.getItem(collectionPendingKey(A)), 'broken');
});

test('collection sync: blocked browser recovery write starts zero saves; failed server load never looks successful', async () => {
  let saves = 0;
  const noStorage = {
    getItem: () => null,
    setItem: () => {
      throw Error('quota');
    },
    removeItem: () => {},
  };
  const s = new CollectionSync(
    A,
    {
      load: async () => ({ rows: [], revision: 0 }),
      save: async () => {
        saves++;
        return 1;
      },
    },
    noStorage,
  );
  await s.load();
  await assert.rejects(s.write([entry()]));
  assert.equal(saves, 0);
  assert.equal(s.value.rows.length, 0);
  const failed = new CollectionSync(
    A,
    {
      load: async () => {
        throw Error();
      },
      save: async () => {
        saves++;
        return 1;
      },
    },
    memory(),
  );
  await failed.load();
  assert.equal(failed.value.loaded, false);
  assert.equal(failed.value.busy, false);
  assert.ok(failed.value.error);
  await assert.rejects(failed.write([entry()]));
  assert.equal(saves, 0);
});
test('collection sync: another tab pending is not overwritten; normal confirmed journals are cleaned only after ACK', async () => {
  const storage = memory();
  const s = new CollectionSync(
    A,
    { load: async () => ({ rows: [], revision: 0 }), save: async () => 1 },
    storage,
  );
  await s.load();
  storage.setItem(collectionPendingKey(A), 'other-tab');
  await assert.rejects(s.write([entry()]));
  assert.equal(storage.getItem(collectionPendingKey(A)), 'other-tab');
  storage.removeItem(collectionPendingKey(A));
  await s.write([entry()]);
  assert.equal(storage.map.size, 0);
});
