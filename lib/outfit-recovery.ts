import type { Garment, Outfit } from './types';
import { isOutfitEvaluation } from './outfit-evaluation';
// Local in-memory identity only. Never sent, persisted or logged; includes photos
// and metadata so an edited item cannot silently inherit an old judgement.
// A signed URL is a temporary access credential, not the identity of a cloud photo.
export function outfitInputKey(
  items: Garment[],
  occasion: string,
  anchor: string | undefined,
  offset: number,
  styles: string[],
) {
  const stableItems = items.map(g => {
    let image = g.image;
    if (g.cloudImage) {
      try {
        const url = new URL(image);
        const pathname = decodeURIComponent(url.pathname);
        if (url.protocol === 'https:' && pathname.includes('/storage/v1/object/sign/') && pathname.endsWith('/'+g.cloudImage.path))
          image = 'cloud-photo:' + g.cloudImage.id + ':' + g.cloudImage.path;
      } catch { /* Local/data photos retain their full identity. */ }
    }
    const {createdAt,...fields}=g;
    return Object.fromEntries(Object.entries({...fields,image}).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,k==='cloudImage'&&v?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v]));
  });
  return JSON.stringify({ items:stableItems.sort((a,b)=>String(a.id).localeCompare(String(b.id))), occasion, anchor, offset, styles });
}
export type EvaluatedSnapshot = { key: string; outfits: Outfit[] };
export function retainedEvaluations(
  snapshot: EvaluatedSnapshot | null,
  key: string,
  candidates: Outfit[],
): Outfit[] {
  if (!snapshot || snapshot.key !== key) return [];
  return snapshot.outfits.filter((o) => {
    const c = candidates.find((c) => c.id === o.id);
    return (
      !!c &&
      c.occasion === o.occasion &&
      JSON.stringify(c.itemIds) === JSON.stringify(o.itemIds) &&
      !!o.evaluation &&
      isOutfitEvaluation(o.evaluation) &&
      o.evaluation.protocol === 'outfit-v4-compare'
    );
  });
}
