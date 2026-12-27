import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { POST as defaultProductRoute } from '../app/api/products/import/route';
import { matchProductLink, type ProductShop } from '../lib/product-link-contract';
import { importShopifyProduct, productImportHandler } from '../lib/shopify-product';
const shops: ProductShop[] = [
  {
    id: 'offline-fixture',
    origin: 'https://synthetic-shop.invalid',
    locale: '/',
    imagePrefix: '/cdn/shop/files/',
  },
];
const url = shops[0].origin + '/products/fixture-shirt';
const data = () => ({
  handle: 'fixture-shirt',
  title: '합성 상품',
  featured_image: '/cdn/shop/files/item.png',
  variants: [{ id: 1, title: 'Ivory / M', options: ['Ivory', 'M'] }],
  price: 9999,
  available: true,
  description: 'must not pass through',
});
test('Shopify narrow contract is default-off and rejects arbitrary/private/encoded/redirect/query paths before fetch', async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    throw Error();
  }) as typeof fetch;
  for (const v of [
    url,
    'http://synthetic-shop.invalid/products/fixture-shirt',
    'https://127.0.0.1/products/x',
    'https://[::1]/products/x',
    'https://localhost/products/x',
    'https://evil.invalid/products/x',
    shops[0].origin + '/products/%2e%2e/x',
    url + '?variant=1',
    url + '#x',
    shops[0].origin + '/products/../products/x',
    'https://user@synthetic-shop.invalid/products/x',
    url + '.js',
    url + '/',
  ]) {
    assert.equal(matchProductLink(v), null);
    if (v !== url) assert.equal(matchProductLink(v, shops), null);
  }
  await assert.rejects(importShopifyProduct(url, [], fetcher));
  assert.equal(calls, 0);
  const request = new Request('http://local/api/products/import', {
    method: 'POST',
    body: 'broken',
  });
  assert.equal((await productImportHandler([], fetcher)(request)).status, 422);
  assert.equal(calls, 0);
});
test('Shopify fixture returns only bounded title/metadata-free representative image/options, same-origin two GETs and no AI', async () => {
  const png = await sharp({ create: { width: 32, height: 36, channels: 3, background: '#eeeecc' } })
    .png()
    .withMetadata({ exif: { IFD0: { Artist: 'REMOVE_SYNTHETIC' } } })
    .toBuffer();
  const calls: string[] = [];
  const fetcher = (async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.method, 'GET');
    assert.ok(init?.signal);
    return String(input).endsWith('.js')
      ? Response.json(data())
      : new Response(png, { headers: { 'content-type': 'image/png' } });
  }) as typeof fetch;
  const result = await importShopifyProduct(url, shops, fetcher);
  assert.equal(result.title, '합성 상품');
  assert.deepEqual(result.variants, [{ id: '1', title: 'Ivory / M', options: ['Ivory', 'M'] }]);
  assert.deepEqual(Object.keys(result).sort(), ['handle', 'image', 'source', 'title', 'variants']);
  assert.deepEqual(calls, [url + '.js', shops[0].origin + '/cdn/shop/files/item.png']);
  const info = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).metadata();
  assert.equal(info.exif, undefined);
  assert.equal(info.format, 'jpeg');
});
test('Shopify rejects HTTP/type/size/redirect/invalid identity/external image; bounded error response and no second request', async () => {
  const variants = [
    new Response('', { status: 302, headers: { location: 'https://evil.invalid' } }),
    new Response('x', { headers: { 'content-type': 'text/html' } }),
    new Response('x', {
      headers: { 'content-type': 'application/json', 'content-length': '262145' },
    }),
    Response.json({ ...data(), handle: 'other' }),
    Response.json({ ...data(), featured_image: 'https://evil.invalid/p.png' }),
    Response.json({ ...data(), featured_image: 'http://127.0.0.1/x.png' }),
    Response.json({ ...data(), featured_image: '/cdn/shop/files/%2e%2e/x.png' }),
    Response.json({ ...data(), featured_image: '/cdn/shop/files/x.svg' }),
  ];
  for (const response of variants) {
    let calls = 0;
    const fetcher = (async () => {
      calls++;
      return response;
    }) as typeof fetch;
    await assert.rejects(importShopifyProduct(url, shops, fetcher));
    assert.equal(calls, 1);
  }
  let count = 0;
  const badImage = (async () =>
    ++count === 1
      ? Response.json(data())
      : new Response('svg', { headers: { 'content-type': 'image/svg+xml' } })) as typeof fetch;
  await assert.rejects(importShopifyProduct(url, shops, badImage));
  assert.equal(count, 2);
  let calls = 0;
  const handler = productImportHandler(shops, (async () => {
    calls++;
    throw Error('PRIVATE_RAW_NOT_EXPOSE');
  }) as typeof fetch);
  const response = await handler(
    new Request('http://local', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    }),
  );
  assert.equal(response.status, 422);
  assert.ok(!(await response.text()).includes('PRIVATE_RAW'));
  assert.equal(calls, 1);
});
test('Shopify endpoint rejects injected origins and oversized request; disabled path does not read body', async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    throw Error();
  }) as typeof fetch;
  for (const body of [
    JSON.stringify({ url, origin: shops[0].origin }),
    'x'.repeat(2049),
    JSON.stringify({ url: 'https://evil.invalid/products/a' }),
  ])
    assert.equal(
      (
        await productImportHandler(
          shops,
          fetcher,
        )(
          new Request('http://local', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
          }),
        )
      ).status,
      422,
    );
  const noBody = {
    get body() {
      throw Error('read not allowed');
    },
  } as unknown as Request;
  assert.equal((await productImportHandler([], fetcher)(noBody)).status, 422);
  assert.equal(calls, 0);
});

test('Shopify streamed limits, deadline/transport failure and actual image decoding fail closed without retries', async () => {
  let calls = 0;
  const huge = new Uint8Array(262145);
  await assert.rejects(
    importShopifyProduct(url, shops, (async () => {
      calls++;
      return new Response(huge, { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch),
  );
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(
    importShopifyProduct(url, shops, (async () => {
      calls++;
      throw new DOMException('PRIVATE_TIMEOUT', 'AbortError');
    }) as typeof fetch),
  );
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(
    importShopifyProduct(url, shops, (async () =>
      ++calls === 1
        ? Response.json(data())
        : new Response('not an image', {
            headers: { 'content-type': 'image/png' },
          })) as typeof fetch),
  );
  assert.equal(calls, 2);
});

test('actual product route stays disabled before Auth/body and makes zero fetches with source registry empty', async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw Error('no external');
  };
  try {
    const request = {
      get body() {
        throw Error('must not read');
      },
    } as unknown as Request;
    assert.equal((await defaultProductRoute(request)).status, 422);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Shopify request-to-normalized-response fixture and optional variant omission never forwards merchant extras', async () => {
  const png = await sharp({ create: { width: 16, height: 18, channels: 3, background: '#cccccc' } })
    .png()
    .toBuffer();
  let calls = 0;
  const fetcher = (async () =>
    ++calls === 1
      ? Response.json({ ...data(), variants: [{ id: 2, title: '<unsafe>', options: [] }] })
      : new Response(png, { headers: { 'content-type': 'image/png' } })) as typeof fetch;
  const response = await productImportHandler(
    shops,
    fetcher,
  )(
    new Request('http://local/api/products/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
  const result = await response.json();
  assert.deepEqual(result.variants, []);
  assert.equal(result.price, undefined);
  assert.equal(result.available, undefined);
  assert.equal(result.description, undefined);
  assert.equal(result.title, '합성 상품');
});
