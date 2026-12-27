'use client';
import { supabase } from './supabase-client';
import { parseCollections } from './collections';
import type { CollectionTransport } from './collection-sync';
export const collectionTransport: CollectionTransport = {
  async load(owner) {
    const { data, error } = await supabase()
      .rpc('wardrobe_load_collections', { p_user_id: owner })
      .abortSignal(AbortSignal.timeout(15000));
    if (error || !data || !Number.isSafeInteger(data.revision) || data.revision < 0)
      throw Error('COLLECTION_LOAD');
    return {
      revision: data.revision,
      rows: parseCollections(JSON.stringify({ version: 1, rows: data.rows })),
    };
  },
  async save(owner, revision, rows) {
    const { data, error } = await supabase()
      .rpc('wardrobe_save_collections', {
        p_user_id: owner,
        p_expected_revision: revision,
        p_rows: rows,
      })
      .abortSignal(AbortSignal.timeout(15000));
    if (error)
      throw Error(
        error.message === 'COLLECTION_CONFLICT' ? 'COLLECTION_CONFLICT' : 'COLLECTION_SAVE',
      );
    if (!Number.isSafeInteger(data) || data < 0) throw Error('COLLECTION_SAVE');
    return data;
  },
};
