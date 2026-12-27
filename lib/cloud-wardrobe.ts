'use client';
import type {
  WardrobeState,
  Garment,
  Outfit,
  Category,
  GarmentType,
  SleeveType,
  WearRecord,
} from './types';
import { initialState } from './seed';
import { supabase } from './supabase-client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudSnapshot } from './cloud-mapping';
const bucket = 'stylai-garments';
export type CloudCache = { state: WardrobeState; revision: number; pending: boolean };
export function emptyCloudState(): WardrobeState {
  return {
    ...initialState(),
    loggedIn: true,
    onboarded: false,
    garments: [],
    records: [],
    likes: [],
    evaluatedOutfits: [],
    profile: { nickname: '나', styles: [], colors: [], region: '' },
  };
}
async function cacheDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('stylai-cloud-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('accounts');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error('로컬 복구 저장소를 열지 못했어요.'));
  });
}
export async function readCloudCache(userId: string): Promise<CloudCache | undefined> {
  const db = await cacheDb();
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction('accounts').objectStore('accounts').get(userId);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}
export async function writeCloudCache(userId: string, value: CloudCache) {
  const db = await cacheDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('accounts', 'readwrite');
      tx.objectStore('accounts').put(value, userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error('복구 데이터를 저장하지 못했어요.'));
    });
  } finally {
    db.close();
  }
}
function check(error: { message: string; code?: string } | null) {
  if (error) {
    if (error.message.includes('WARDROBE_CONFLICT'))
      throw new Error(
        '다른 창이나 기기에서 옷장이 변경됐어요. 현재 변경은 복구용으로 보관했어요. 덮어쓰지 않고 다시 불러와야 해요.',
      );
    if (error.code === 'PGRST202' || error.code === '42703')
      throw new Error('Supabase 추가 SQL(202612010002, 202612120003)을 순서대로 적용해주세요.');
    throw new Error('서버 저장에 실패했어요. 연결·로그인 상태와 DB 접근 정책을 확인해주세요.');
  }
}
export async function loadCloudWardrobe(
  userId: string,
  isCurrent: () => boolean = () => true,
  client?: SupabaseClient,
): Promise<CloudCache> {
  const assertCurrent = () => {
    if (!isCurrent()) throw new Error('계정이 변경되어 이전 옷장 요청을 중단했어요.');
  };
  assertCurrent();
  const c = client ?? supabase();
  const [profile, garments, images, outfits, parts, feedback, records] = await Promise.all([
    c.from('wardrobe_profiles').select('*').eq('user_id', userId).maybeSingle(),
    c
      .from('wardrobe_garments')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    c.from('wardrobe_images').select('*', { count: 'exact' }).eq('user_id', userId).eq('is_primary', true),
    c.from('wardrobe_outfits').select('*', { count: 'exact' }).eq('user_id', userId),
    c.from('wardrobe_outfit_items').select('*', { count: 'exact' }).eq('user_id', userId).order('position'),
    c.from('wardrobe_feedback').select('*', { count: 'exact' }).eq('user_id', userId),
    c.from('wardrobe_wear_records').select('*', { count: 'exact' }).eq('user_id', userId),
  ]);
  assertCurrent();
  for (const r of [profile, garments, images, outfits, parts, feedback, records]) check(r.error);
  const p = profile.data;
  const completeError = () => new Error('서버 옷장 전체를 확인하지 못했어요. 덮어쓰지 않고 다시 불러와야 해요.');
  for (const r of [garments, images, outfits, parts, feedback, records]) {
    if (!Array.isArray(r.data) || !Number.isSafeInteger(r.count) || r.count !== r.data.length ||
        r.data.some((row) => row.user_id !== userId)) throw completeError();
  }
  if (p && (p.user_id !== userId || !Number.isSafeInteger(p.sync_revision) || p.sync_revision < 0)) throw completeError();
  if (!p && [garments, images, outfits, parts, feedback, records].some(r => r.data!.length)) throw completeError();
  const state = emptyCloudState();
  if (p) {
    state.profile = { nickname: p.nickname, styles: p.styles, colors: p.colors, region: p.region };
    state.onboarded = p.onboarded;
  }
  // Fresh private URLs are obtained on load; permanent paths are kept separately.
  const urls = new Map<string, string>();
  if (images.data?.length) {
    const signed = await c.storage.from(bucket).createSignedUrls(
      images.data.map((i) => i.storage_path),
      3600,
    );
    assertCurrent();
    check(signed.error);
    for (const i of signed.data || []) {
      if (i.error || !i.signedUrl)
        throw new Error('저장한 사진을 열지 못했어요. 사진 접근 권한을 확인해주세요.');
      urls.set(i.path!, i.signedUrl);
    }
  }
  state.garments = (garments.data || []).map((g) => {
    const img = images.data?.find((i) => i.garment_id === g.id);
    if (!img || !urls.has(img.storage_path))
      throw new Error('옷의 대표 사진이 없어요. 저장 상태를 확인해주세요.');
    return {
      id: g.id,
      name: g.name,
      category: g.category as Category,
      type: g.type as GarmentType,
      sleeve: g.sleeve as SleeveType,
      color: g.color,
      style: g.style,
      pattern: g.pattern,
      neckline: g.neckline,
      materialGuess: g.material_guess,
      uncertainFields: g.uncertain_fields,
      reviewed: g.reviewed,
      excluded: g.excluded,
      source: g.source,
      createdAt: g.created_at,
      image: urls.get(img.storage_path)!,
      cloudImage: { id: img.id, path: img.storage_path, mime: img.mime_type, size: img.byte_size },
    } as Garment;
  });
  const mapped = new Map<string, Outfit>();
  for (const o of outfits.data || []) {
    const ids = (parts.data || []).filter((i) => i.outfit_id === o.id).map((i) => i.garment_id);
    if (ids.length >= 2 && ids.every((id) => state.garments.some((g) => g.id === id)))
      mapped.set(o.id, {
        id: o.client_id || 'outfit:' + ids.join(':'),
        itemIds: ids,
        title: o.title,
        occasion: o.occasion,
        evaluation: o.evaluation || undefined,
      });
  }
  // Keep unliked/ungraded server compositions without turning them into recommendations.
  if (mapped.size !== outfits.data!.length) throw completeError();
  state.cloudPreservedOutfits = [...mapped.entries()].map(([serverId,o]) => ({...o,serverId}));
  state.evaluatedOutfits = [...mapped.values()].filter((o) => o.evaluation);
  state.likes = (feedback.data || [])
    .filter((f) => f.rating === 'like' && mapped.has(f.outfit_id))
    .map((f) => mapped.get(f.outfit_id)!.id);
  state.dislikedOutfits = (feedback.data || [])
    .filter((f) => f.rating === 'dislike' && mapped.has(f.outfit_id))
    .map((f) => {
      const o = mapped.get(f.outfit_id)!;
      return { itemIds: o.itemIds, occasion: o.occasion };
    });
  state.records = (records.data || []).map(
    (r) =>
      ({
        id: r.id,
        itemIds: (r.item_ids_snapshot?.length
          ? r.item_ids_snapshot
          : mapped.get(r.outfit_id)?.itemIds || []
        ),
        date: r.wear_date,
        status: r.status,
        note: r.note,
      }) as WearRecord,
  );
  const finalProfile = await c.from('wardrobe_profiles').select('*').eq('user_id', userId).maybeSingle();
  assertCurrent();
  check(finalProfile.error);
  if ((finalProfile.data?.sync_revision ?? null) !== (p?.sync_revision ?? null) ||
      (finalProfile.data && finalProfile.data.user_id !== userId)) throw completeError();
  return { state, revision: p?.sync_revision ?? 0, pending: false };
}
export async function prepareCloudImages(
  userId: string,
  state: WardrobeState,
): Promise<WardrobeState> {
  const garments: Garment[] = [];
  for (const g of state.garments) {
    if (g.cloudImage?.path.startsWith(userId + '/') && !g.image.startsWith('data:')) {
      garments.push(g);
      continue;
    }
    // Only local uploads/static sample files are imported. No arbitrary URL fetch.
    if (!g.image.startsWith('data:image/') && !/^\/clothes\/[\w-]+\.(jpg|png|webp)$/.test(g.image))
      throw new Error('이 사진은 이전할 수 없어요. 원본 사진을 다시 선택해주세요.');
    const response = await fetch(g.image);
    if (!response.ok) throw new Error('등록할 사진을 읽지 못했어요.');
    const blob = await response.blob();
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(blob.type) ||
      blob.size > 12 * 1024 * 1024
    )
      throw new Error('사진은 JPG·PNG·WebP 12MB 이하여야 해요.');
    const imageId = crypto.randomUUID();
    const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/png' ? 'png' : 'webp';
    const storagePath = `${userId}/${encodeURIComponent(g.id)}/${imageId}.${ext}`;
    const { error } = await supabase()
      .storage.from(bucket)
      .upload(storagePath, blob, { contentType: blob.type, upsert: false });
    check(error);
    const signed = await supabase().storage.from(bucket).createSignedUrl(storagePath, 3600);
    check(signed.error);
    garments.push({
      ...g,
      image: signed.data!.signedUrl,
      cloudImage: { id: imageId, path: storagePath, mime: blob.type, size: blob.size },
    });
  }
  return garments.every((g, i) => g === state.garments[i]) ? state : { ...state, garments };
}
export async function saveCloudWardrobe(state: WardrobeState, revision: number) {
  const { data, error } = await supabase().rpc('wardrobe_save_feedback', {
    p_expected_revision: revision,
    p_data: cloudSnapshot(state),
  });
  check(error);
  if (typeof data !== 'number') throw new Error('서버 저장 결과를 확인하지 못했어요.');
  return data;
}

export async function downloadInferencePhoto(g: Garment): Promise<Blob> {
  if (!g.cloudImage) throw new Error('분석할 사진을 읽지 못했어요.');
  const { data, error } = await supabase().storage.from(bucket).download(g.cloudImage.path);
  check(error);
  if (!data || data.size > 12 * 1024 * 1024) throw new Error('분석할 사진을 읽지 못했어요.');
  return data;
}

export async function imageForInference(g: Garment): Promise<string> {
  if (!g.cloudImage) return g.image;
  const data = await downloadInferencePhoto(g);
  // The stored original can be 12MB; the outfit route accepts only 3MB per image/20MB total.
  // Normalize an ephemeral inference copy just like registration, never replace the original.
  const { readPhoto } = await import('./photo');
  const image = await readPhoto(new File([data], 'inference-photo', { type: data.type || g.cloudImage.mime }));
  if (!image.startsWith('data:image/jpeg;base64,') || image.length > 700_000)
    throw new Error('분석용 사진을 줄이지 못했어요. 사진을 다시 확인해주세요.');
  return image;
}

// Renew only private URLs; never reload or overwrite wardrobe/history data.
export async function renewCloudPhotoUrls(userId: string, garments: Garment[], client?: SupabaseClient): Promise<Map<string,string>> {
  const paths = [...new Set(garments.flatMap(g => g.cloudImage?.path.startsWith(userId + '/') ? [g.cloudImage.path] : []))];
  if (!paths.length) return new Map();
  const signed = await (client ?? supabase()).storage.from(bucket).createSignedUrls(paths,3600);
  check(signed.error);
  const urls = new Map<string,string>();
  for (const row of signed.data ?? []) if (row.path && paths.includes(row.path) && row.signedUrl && !row.error) urls.set(row.path,row.signedUrl);
  return urls;
}
