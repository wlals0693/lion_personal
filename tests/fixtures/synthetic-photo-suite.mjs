// Test-only read boundary: replace sample photo reads with generated JPEG bytes.
// Does not rewrite files. All external fetches are blocked unless a test replaces
// fetch with its own deterministic mock. Never use as production middleware.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
const synthetic = await sharp({
  create: { width: 8, height: 8, channels: 3, background: '#64758a' },
})
  .jpeg()
  .toBuffer();
const isPhoto = (p) => {
  let value;
  try {
    value = p instanceof URL ? fileURLToPath(p) : String(p);
  } catch {
    return false;
  }
  return /(?:^|[\\/])public[\\/]clothes[\\/][\w-]+\.(?:jpg|jpeg|png|webp)$/i.test(value);
};
const result = (encoding) =>
  typeof encoding === 'string'
    ? synthetic.toString(encoding)
    : encoding?.encoding
      ? synthetic.toString(encoding.encoding)
      : Buffer.from(synthetic);
const originalAsync = fs.promises.readFile,
  originalSync = fs.readFileSync,
  originalCallback = fs.readFile;
fs.promises.readFile = async function (p, options) {
  return isPhoto(p) ? result(options) : originalAsync.call(this, p, options);
};
fs.readFileSync = function (p, options) {
  return isPhoto(p) ? result(options) : originalSync.call(this, p, options);
};
fs.readFile = function (p, options, callback) {
  if (!isPhoto(p)) return originalCallback.apply(this, arguments);
  const cb = typeof options === 'function' ? options : callback;
  queueMicrotask(() => cb(null, result(typeof options === 'function' ? undefined : options)));
};
syncBuiltinESMExports();
globalThis.fetch = async () => {
  throw Error('SYNTHETIC_SUITE_EXTERNAL_FETCH_BLOCKED');
};
