// Server only. A browser token is untrusted until Supabase Auth getUser verifies it.
import { createClient } from '@supabase/supabase-js';
const denied = (status: number) =>
  Response.json(
    {
      error:
        status === 401
          ? '로그인이 확인되지 않아요. 다시 로그인한 뒤 시도해주세요.'
          : '지금은 로그인 확인을 이용하기 어려워요. 잠시 후 다시 시도해주세요.',
      code: status === 401 ? 'AI_AUTH_REQUIRED' : 'AI_AUTH_UNAVAILABLE',
    },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
export type AiIdentity = { kind: 'verified'; userId: string } | { kind: 'local-offline' };
export async function verifyAiIdentity(request?: Request): Promise<Response | AiIdentity> {
  if (
    ['development', 'test'].includes(process.env.NODE_ENV || '') &&
    process.env.WARDROBE_DEV_AUTH_MODE === 'offline'
  )
    return { kind: 'local-offline' };
  const token = request?.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
  if (!token) return denied(401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key || /[\r\n]/.test(key)) return denied(503);
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    )
      return denied(503);
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            redirect: 'error',
            cache: 'no-store',
            signal: request
              ? AbortSignal.any([request.signal, AbortSignal.timeout(5000)])
              : AbortSignal.timeout(5000),
          }),
      },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error) return denied(error.status === 401 || error.status === 403 ? 401 : 503);
    if (
      !data.user ||
      typeof data.user.id !== 'string' ||
      !data.user.id ||
      data.user.is_anonymous === true
    )
      return denied(401);
    return { kind: 'verified', userId: data.user.id };
  } catch {
    return denied(503);
  }
}
export async function verifyAiSession(request?: Request): Promise<Response | null> {
  const identity = await verifyAiIdentity(request);
  return identity instanceof Response ? identity : null;
}
