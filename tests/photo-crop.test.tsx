import test from 'node:test';
import assert from 'node:assert/strict';
import { cropPixelRect, cropPhoto } from '../lib/photo-crop';
test('crop rectangle validates normalized bounds/render budget/minimum pixels without inferring an object', () => {
  assert.deepEqual(cropPixelRect({ x: 0, y: 0, width: 50, height: 100 }, 480, 420), {
    x: 0,
    y: 0,
    width: 240,
    height: 420,
  });
  assert.deepEqual(cropPixelRect({ x: 50, y: 0, width: 50, height: 100 }, 480, 420), {
    x: 240,
    y: 0,
    width: 240,
    height: 420,
  });
  for (const r of [
    { x: 0, y: 0, width: 0, height: 100 },
    { x: 80, y: 0, width: 50, height: 100 },
    { x: -1, y: 0, width: 50, height: 50 },
    { x: 0, y: 0, width: NaN, height: 100 },
    { x: 0, y: 0, width: 1, height: 1 },
  ])
    assert.throws(() => cropPixelRect(r, 480, 420));
  for (const [w, h] of [
    [901, 420],
    [480, 901],
    [0, 1],
    [1.5, 420],
  ])
    assert.throws(() => cropPixelRect({ x: 0, y: 0, width: 50, height: 100 }, w, h));
});

test('crop only accepts local normalized raster data; remote/unsupported sources fail before browser decode or requests', async () => {
  for (const source of [
    'https://unapproved.invalid/photo.png',
    'data:image/svg+xml;base64,AAAA',
    'data:text/html;base64,AAAA',
    '',
  ])
    await assert.rejects(cropPhoto(source, { x: 0, y: 0, width: 50, height: 100 }));
});
