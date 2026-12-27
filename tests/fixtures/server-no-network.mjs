// Protective server preload used only by the local reviewer browser test.
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const output = process.env.WARDROBE_CANARY_REPORT;
const allowed = fileURLToPath(new URL('../../test-results/', import.meta.url)).replace(
  /[\\/]$/,
  '',
);
export function report(event) {
  if (!output) return;
  const dest = path.resolve(output);
  if (!dest.startsWith(allowed + path.sep)) throw Error('Invalid canary report');
  mkdirSync(path.dirname(dest), { recursive: true });
  appendFileSync(dest, JSON.stringify({ event, pid: process.pid }) + '\n');
}
report('installed');
const native = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
  );
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    report('external-fetch-blocked');
    throw new Error('OFFLINE_CANARY_BLOCKED');
  }
  return native(input, init);
};
