import { OutfitRequestError } from './outfit-request-error';
import { aiAuthHeaders } from './ai-auth-headers';
import { composeByteLimit, composeImageLimit, type ComposeInput, type ComposeResult } from './compose-looks';

export async function requestComposition(input: ComposeInput, signal: AbortSignal): Promise<ComposeResult> {
  const eligible = input.items.filter(g => !g.excluded);
  const fixed = input.productId || input.anchor;
  const buckets = new Map<string, typeof eligible>();
  for (const g of eligible) if (g.id !== fixed) {
    const bucket = buckets.get(g.category) || [];
    bucket.push(g);
    buckets.set(g.category, bucket);
  }
  const selected = eligible.filter(g => g.id === fixed);
  const product = input.productId && selected.find(g => g.id === input.productId);
  if (product) {
    const base64 = /^data:image\/(?:jpeg|png|webp);base64,([\s\S]+)$/.exec(product.image)?.[1];
    const byteLength = base64 && base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
    const priority = (g: typeof product) =>
      g.image === product.image ? 3 :
      byteLength && g.cloudImage?.size === byteLength ? 2 :
      product.type && product.type !== 'unknown' && product.type !== 'other' && g.type === product.type ? 1 : 0;
    buckets.get(product.category)?.sort((a,b) => priority(b) - priority(a));
  }
  const quotas = new Map<string, number>();
  let remaining = composeImageLimit - selected.length;
  while (remaining && [...buckets].some(([category,bucket]) => (quotas.get(category) ?? 0) < bucket.length)) {
    for (const [category,bucket] of buckets) {
      const count = quotas.get(category) ?? 0;
      if (remaining && count < bucket.length) {
        quotas.set(category,count+1);
        remaining--;
      }
    }
  }
  for (const [category,bucket] of buckets) {
    const count = quotas.get(category) ?? 0;
    const start = ((input.offset ?? 0) * count) % bucket.length;
    for (let i=0;i<count;i++) selected.push(bucket[(start+i)%bucket.length]);
  }
  const items = await prepareCompositionItems(selected, signal, !!product);
  const ids = new Set(items.map(g => g.id));
  const activity = input.activity?.filter(row => row.ids.every(id => ids.has(id))).slice(0, 24);
  const body = JSON.stringify({...input, items, activity});
  if (new TextEncoder().encode(body).length > composeByteLimit) throw Error('사진과 제외 목록이 분석 용량을 넘었어요.');
  const deadline = AbortSignal.timeout(110_000);
  let response: Response;
  try {
    response = await fetch('/api/looks/compose', {
    method: 'POST', headers: {'Content-Type':'application/json', ...await aiAuthHeaders()},
      body, signal: AbortSignal.any([signal, deadline]), redirect: 'error',
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new OutfitRequestError(deadline.aborted ? 'timeout' : 'network');
  }
  const value = await response.json().catch(() => null);
  if (deadline.aborted || response.status === 504) throw new OutfitRequestError('timeout');
  if (response.status === 401) throw new OutfitRequestError('auth');
  if (value?.code === 'AI_DAILY_LIMIT') throw new OutfitRequestError('daily_limit');
  if (value?.code === 'COMPOSE_BUSY') throw new OutfitRequestError('busy');
  if (response.status === 503) throw new OutfitRequestError('unavailable');
  if (!response.ok || !value) throw Error(value?.error || (response.status === 413 ? '사진 용량이 분석 한도를 넘었어요.' : '코디 분석을 완료하지 못했어요.'));
  return {...value, sent: items.length, total: eligible.length};
}

export async function prepareCompositionItems(selected: ComposeInput['items'], signal: AbortSignal, rawCloud = false) {
  const items: ComposeInput['items'] = [];
  for (const garment of selected) {
    signal.throwIfAborted();
    let photo: Blob;
    if (rawCloud && garment.cloudImage) {
      // Decode the stored photo directly so it is not recompressed twice before comparison.
      photo = await (await import('./cloud-wardrobe')).downloadInferencePhoto(garment);
    } else {
      const source = garment.cloudImage
        ? await (await import('./cloud-wardrobe')).imageForInference(garment) : garment.image;
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(source) && !/^\/clothes\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(source)) throw Error('분석할 옷 사진을 확인해주세요.');
      const response = await fetch(source, { signal });
      if (!response.ok) throw Error('분석할 옷 사진을 불러오지 못했어요.');
      photo = await response.blob();
    }
    signal.throwIfAborted();
    const bitmap = await createImageBitmap(photo);
    const canvas = document.createElement('canvas');
    try {
      const scale = Math.min(1, 448 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('사진을 준비하지 못했어요.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const {id, name, category, type, color, pattern, sleeve, reviewed, uncertainFields} = garment;
      items.push({ id, name, category, type, color, pattern, sleeve, reviewed, uncertainFields, image: canvas.toDataURL('image/jpeg', 0.7), excluded: false, style: '', source: 'upload', createdAt: '' });
    } finally { bitmap.close(); }
  }
  return items;
}
