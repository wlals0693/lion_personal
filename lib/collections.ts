import type { Garment, Outfit } from './types';
export type CollectionEntry = {
  key: string;
  title: string;
  itemIds: string[];
  occasion: string;
  createdAt: string;
  unassessed: boolean;
};
export const collectionKey = (o: Pick<Outfit, 'itemIds' | 'occasion'>) =>
  JSON.stringify([o.occasion, [...o.itemIds].sort()]);
export function ownedCollectionEligible(o: Outfit, items: Garment[]) {
  if (o.itemIds.length < 2 || o.itemIds.length > 4 || new Set(o.itemIds).size !== o.itemIds.length)
    return false;
  const selected = o.itemIds.map((id) => items.find((g) => g.id === id && !g.excluded));
  if (selected.some((g) => !g)) return false;
  const slots = selected.map((g) => g!.category);
  return (
    new Set(slots).size === slots.length &&
    slots.includes('신발') &&
    (slots.includes('원피스')
      ? !slots.includes('상의') && !slots.includes('하의')
      : slots.includes('상의') && slots.includes('하의')) &&
    (!o.evaluation ||
      (o.evaluation.decision === 'recommend' && o.evaluation.context === 'suitable'))
  );
}
export function parseCollections(raw: string | null): CollectionEntry[] {
  if (!raw) return [];
  if (raw.length > 1_000_000) throw Error('COLLECTION_INVALID');
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.rows) || data.rows.length > 200)
    throw Error('COLLECTION_INVALID');
  const keys = new Set<string>();
  for (const r of data.rows) {
    if (
      !r ||
      typeof r.key !== 'string' ||
      typeof r.title !== 'string' ||
      r.title.length > 100 ||
      typeof r.occasion !== 'string' ||
      r.occasion.length > 60 ||
      typeof r.createdAt !== 'string' ||
      typeof r.unassessed !== 'boolean' ||
      !Array.isArray(r.itemIds) ||
      r.itemIds.length < 2 ||
      r.itemIds.length > 4 ||
      new Set(r.itemIds).size !== r.itemIds.length ||
      r.itemIds.some((id: unknown) => typeof id !== 'string' || id.length > 240) ||
      r.key !== collectionKey(r) ||
      keys.has(r.key)
    )
      throw Error('COLLECTION_INVALID');
    keys.add(r.key);
  }
  return data.rows.map((r: CollectionEntry) => ({
    key: r.key,
    title: r.title,
    itemIds: [...r.itemIds],
    occasion: r.occasion,
    createdAt: r.createdAt,
    unassessed: r.unassessed,
  }));
}
export const collectionStorageKey = (owner: string) =>
  'stylai-collections:v1:' + encodeURIComponent(owner);

// New names only: never rename an existing user-edited collection.
export function nextCollectionTitle(rows:Pick<CollectionEntry,'title'>[]) {
  const numbers=rows.flatMap(r=>{const m=/^코디 (\d+)$/.exec(r.title);return m&&Number.isSafeInteger(Number(m[1]))&&Number(m[1])<Number.MAX_SAFE_INTEGER?[Number(m[1])]:[];});
  return `코디 ${Math.max(rows.length,...numbers)+1}`;
}
