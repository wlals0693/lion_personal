import { matchProductLink, type ProductShop, type ImportedProduct } from './product-link-contract';
async function bounded(response: Response, max: number) {
  if (!response.ok || response.redirected || !response.body) throw Error('PRODUCT_UNAVAILABLE');
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw Error('PRODUCT_SIZE');
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw Error('PRODUCT_SIZE');
      chunks.push(value);
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.length > 0 && v.length <= max && !/[<>\u0000-\u001f]/.test(v)
    ? v
    : null;
export async function importShopifyProduct(
  value: string,
  shops: readonly ProductShop[],
  fetcher: typeof fetch,
): Promise<ImportedProduct> {
  const matched = matchProductLink(value, shops);
  if (!matched) throw Error('PRODUCT_UNSUPPORTED');
  const { shop, handle } = matched,
    signal = AbortSignal.timeout(6000);
  const get = (url: string) =>
    fetcher(url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal,
      headers: {
        Accept: url.endsWith('.js') ? 'application/json' : 'image/png,image/jpeg,image/webp',
      },
    });
  const response = await get(shop.origin + shop.locale + 'products/' + handle + '.js');
  if (!/^application\/json(?:;|$)/i.test(response.headers.get('content-type') || ''))
    throw Error('PRODUCT_TYPE');
  const data = JSON.parse(new TextDecoder().decode(await bounded(response, 262144)));
  const title = text(data?.title, 100);
  if (!title || data.handle !== handle) throw Error('PRODUCT_FORMAT');
  const rawImage = typeof data.featured_image === 'string' ? data.featured_image : '';
  if (rawImage.includes('%') || rawImage.includes('\\')) throw Error('PRODUCT_IMAGE');
  const imageURL = new URL(rawImage.startsWith('//') ? 'https:' + rawImage : rawImage, shop.origin);
  // Images must stay under the SAME reviewed origin + exact configured directory.
  if (
    imageURL.origin !== shop.origin ||
    imageURL.username ||
    imageURL.password ||
    imageURL.port ||
    imageURL.hash ||
    imageURL.search ||
    !imageURL.pathname.startsWith(shop.imagePrefix) ||
    !/^[-a-zA-Z0-9_.]+\.(?:png|jpe?g|webp)$/.test(imageURL.pathname.slice(shop.imagePrefix.length))
  )
    throw Error('PRODUCT_IMAGE');
  const picture = await get(imageURL.href);
  if (!/^image\/(?:png|jpeg|webp)(?:;|$)/i.test(picture.headers.get('content-type') || ''))
    throw Error('PRODUCT_TYPE');
  const bytes = await bounded(picture, 3145728);
  const sharp = (await import('sharp')).default;
  const decoder = sharp(bytes, { limitInputPixels: 16000000, animated: false });
  const info = await decoder.metadata();
  if (!['jpeg', 'png', 'webp'].includes(info.format || '') || (info.pages || 1) > 1)
    throw Error('PRODUCT_IMAGE');
  const clean = await decoder
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  const variants = Array.isArray(data.variants)
    ? data.variants.slice(0, 250).flatMap((v: unknown) => {
        if (!v || typeof v !== 'object') return [];
        const r = v as Record<string, unknown>,
          name = text(r.title, 100);
        const id =
          typeof r.id === 'number' && Number.isSafeInteger(r.id) && r.id > 0 ? String(r.id) : null;
        if (!id || !name || !Array.isArray(r.options) || r.options.length > 3) return [];
        const options = r.options.map((o) => text(o, 60));
        return options.every(Boolean) ? [{ id, title: name, options: options as string[] }] : [];
      })
    : [];
  return {
    title,
    image: 'data:image/jpeg;base64,' + clean.toString('base64'),
    variants,
    source: 'shopify-ajax',
    handle,
  };
}
export function productImportHandler(shops: readonly ProductShop[], fetcher: typeof fetch) {
  return async (request: Request) => {
    if (!shops.length)
      return Response.json(
        { error: '연동이 확인된 상점이 없어요. 상품 캡처를 첨부해주세요.' },
        { status: 422 },
      );
    try {
      if (!request.headers.get('content-type')?.startsWith('application/json')) throw Error();
      const body = await bounded(new Response(request.body), 2048),
        data = JSON.parse(new TextDecoder().decode(body));
      if (typeof data.url !== 'string' || Object.keys(data).some((k) => k !== 'url')) throw Error();
      const product = await importShopifyProduct(data.url, shops, fetcher);
      return Response.json(product, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
      return Response.json(
        { error: '이 링크를 가져올 수 없어요. 상품 캡처를 첨부해주세요.' },
        { status: 422, headers: { 'Cache-Control': 'no-store' } },
      );
    }
  };
}
