import type { WardrobeState, Outfit } from './types';
const occasions = ['일상·산책', '출근·등교', '약속·데이트', '여행·나들이'];
export function cloudSnapshot(state: WardrobeState) {
  const garmentIds = new Set(state.garments.map((g) => g.id));
  const outfits = new Map<string, Outfit & { clientId: string; sortedItemIds: string[] }>();
  const add = (
    itemIds: string[],
    occasion: string,
    title = '',
    evaluation?: Outfit['evaluation'],
    clientId?: string,
  ) => {
    if (
      itemIds.length < 2 ||
      itemIds.length > 4 ||
      new Set(itemIds).size !== itemIds.length ||
      itemIds.some((id) => !garmentIds.has(id))
    )
      return undefined;
    occasion = occasions.includes(occasion) ? occasion : occasions[0];
    const sortedItemIds = [...itemIds].sort();
    const preserved = state.cloudPreservedOutfits?.find(o => o.occasion === occasion &&
      JSON.stringify([...o.itemIds].sort()) === JSON.stringify(sortedItemIds));
    const id = preserved?.serverId || JSON.stringify([occasion, sortedItemIds]);
    const old = outfits.get(id);
    outfits.set(id, {
      id,
      clientId: clientId || old?.clientId || 'outfit:' + itemIds.join(':'),
      itemIds,
      sortedItemIds,
      occasion,
      title: title || old?.title || '내 옷으로 만든 코디',
      evaluation: evaluation || old?.evaluation,
    });
    return id;
  };
  for (const o of state.cloudPreservedOutfits || [])
    add(o.itemIds,o.occasion,o.title,undefined,o.id);
  for (const o of state.evaluatedOutfits || [])
    add(o.itemIds, o.occasion, o.title, o.evaluation, o.id);
  const likedOutfitIds = state.likes.flatMap((clientId) => {
    const found = [...(state.evaluatedOutfits || []), ...(state.cloudPreservedOutfits || [])].find((o) => o.id === clientId);
    const ids = found?.itemIds || clientId.replace(/^outfit:/, '').split(':');
    const id = add(ids, found?.occasion || occasions[0], found?.title, found?.evaluation, clientId);
    return id ? [id] : [];
  });
  const recordsByDay = new Map<
    string,
    WardrobeState['records'][number] & { outfitId: string | null }
  >();
  for (const r of state.records) {
    const existing = [...outfits.values()].find(
      (o) => JSON.stringify(o.sortedItemIds) === JSON.stringify([...r.itemIds].sort()),
    );
    const outfitId = add(r.itemIds, existing?.occasion || occasions[0]);
    {
      const key = outfitId ? JSON.stringify([outfitId, r.date]) : r.id;
      const old = recordsByDay.get(key);
      if (!old || r.status === 'recorded')
        recordsByDay.set(key, { ...r, outfitId: outfitId || null });
    }
  }
  const records = [...recordsByDay.values()];
  const dislikedOutfitIds = (state.dislikedOutfits || []).flatMap((o) => {
    const id = add(o.itemIds, o.occasion);
    return id ? [id] : [];
  });
  return {
    profile: state.profile,
    onboarded: state.onboarded,
    garments: state.garments.map(({ image, ...g }) => g),
    outfits: [...outfits.values()],
    likedOutfitIds: [...new Set(likedOutfitIds)],
    dislikedOutfitIds: [...new Set(dislikedOutfitIds)],
    records,
  };
}
