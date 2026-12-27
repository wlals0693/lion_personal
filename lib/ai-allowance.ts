// Server only: shared DB reservation, never a client or in-memory counter.
import type { AiIdentity } from './ai-auth';
const unavailable = () =>
  Response.json(
    {
      error: '지금은 AI 분석 요청을 받을 수 없어요. 잠시 후 다시 시도해주세요.',
      code: 'AI_ALLOWANCE_UNAVAILABLE',
    },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
const local = (identity: AiIdentity) =>
  identity.kind === 'local-offline' &&
  ['development', 'test'].includes(process.env.NODE_ENV || '') &&
  process.env.WARDROBE_DEV_AUTH_MODE === 'offline';
export function aiSwitchBlock(identity: AiIdentity): Response | null {
  if (process.env.WARDROBE_AI_ENABLED === 'true') return null;
  if (process.env.WARDROBE_AI_ENABLED === undefined && local(identity)) return null;
  return unavailable();
}
export async function reserveAiRequest(
  identity: AiIdentity,
  signal?: AbortSignal,
): Promise<Response | null> {
  const disabled = aiSwitchBlock(identity);
  if (disabled) return disabled;
  if (local(identity)) return null; // explicit local mock/offline flow, NEVER production
  if (identity.kind !== 'verified') return unavailable();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim(),
    key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (
    !url ||
    !key ||
    key === process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    /[\r\n]/.test(key)
  )
    return unavailable();
  try {
    const endpoint = new URL(url);
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    )
      return unavailable();
    const response = await fetch(
      url.replace(/\/$/, '') + '/rest/v1/rpc/wardrobe_reserve_ai_request',
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_user_id: identity.userId }),
        redirect: 'error',
        cache: 'no-store',
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
          : AbortSignal.timeout(5000),
      },
    ); // exactly one RPC attempt, no retry/refund after ambiguous failure
    if (!response.ok) return unavailable();
    const result = await response.json();
    if (result?.allowed === true && result.reason === 'reserved') return null;
    if (result?.allowed === false && ['user_limit', 'total_limit'].includes(result.reason))
      return Response.json(
        {
          error: '오늘 AI 분석 요청 한도에 도달했어요. 옷장은 계속 이용할 수 있어요.',
          code: 'AI_DAILY_LIMIT',
        },
        { status: 429, headers: { 'Cache-Control': 'no-store' } },
      );
    return unavailable();
  } catch {
    return unavailable();
  } // no raw DB response, credential or identity logging
}
