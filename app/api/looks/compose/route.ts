import {normalizedMood,moodInstructions} from '@/lib/outfit-moods';
import { compositionGuidance } from '@/lib/compose-guidance';
import { selectionWeather } from '@/lib/current-weather';
import { blockReviewerApi } from '@/lib/release-mode';
import { verifyAiIdentity } from '@/lib/ai-auth';
import { reserveAiRequest } from '@/lib/ai-allowance';
import { BedrockError, bedrockEnabled, bedrockImage, bedrockJson } from '@/lib/bedrock';
import { composeByteLimit, composeImageLimit, recoverComposition, CompositionValidationError, type ComposeInput } from '@/lib/compose-looks';
import { designGuide } from '@/lib/design-grounding';
import { categories } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 120;
const str = (maxLength: number) => ({ type:'string', minLength:1, maxLength });
const choice = (values: readonly string[]) => ({ type:'string', enum:values });
const obj = (properties: Record<string, unknown>) => ({ type:'object', properties, required:Object.keys(properties), additionalProperties:false });
const array = (items: unknown, maxItems: number, minItems = 0) => ({ type:'array', items, maxItems, minItems });

function decodeModelIds(value: unknown, realIds: Map<string,string>, labels: Map<string,string>) {
  const v = value as {summary?:unknown;looks?:unknown;overlaps?:unknown} | null;
  const decode = (id: unknown) => typeof id === 'string' ? realIds.get(id) : undefined;
  const explain = (s: unknown) => typeof s === 'string'
    ? s.replace(/\bg\d+\b/gi, code => labels.get(code.toLowerCase()) ?? '해당 옷') : s;
  return {
    summary:explain(v?.summary),
    looks:Array.isArray(v?.looks) ? v.looks.map(row=>({
      ...row, ids:Array.isArray(row?.ids) ? row.ids.map(decode) : undefined,
      reason:explain(row?.reason), benefit:explain(row?.benefit),
      facts:Array.isArray(row?.facts) ? row.facts.map((fact:{id?:unknown;text?:unknown} | null)=>({...fact,id:decode(fact?.id),text:explain(fact?.text)})) : undefined,
    })) : undefined,
    overlaps:Array.isArray(v?.overlaps) ? v.overlaps.map(row=>({...row,id:decode(row?.id),similarity:explain(row?.similarity),difference:explain(row?.difference)})) : undefined,
  };
}

export async function POST(request: Request) {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  const blocked = blockReviewerApi();
  if (blocked) return blocked;
  const identity = await verifyAiIdentity(request);
  if (identity instanceof Response) return identity;
  const allowance = await reserveAiRequest(identity, request.signal);
  if (allowance) return allowance;
  const fail = (status: number, error: string, code?: string) => Response.json({ error, code, requestId }, { status, headers: { 'Cache-Control': 'no-store' } });
  if (!bedrockEnabled()) return fail(503, '지금은 코디 분석을 이용할 수 없어요.');
  let input: ComposeInput;
  let photos: Buffer[];
  try {
    if (Number(request.headers.get('content-length')) > composeByteLimit) return fail(413, '사진 용량이 분석 한도를 넘었어요.');
    const body = await request.text();
    if (Buffer.byteLength(body) > composeByteLimit) return fail(413, '사진 용량이 분석 한도를 넘었어요.');
    input = JSON.parse(body);
    normalizedMood(input);
    if (!Array.isArray(input.items) || !input.items.length || input.items.length > composeImageLimit || typeof input.occasion !== 'string' || input.occasion.length > 120 || !Array.isArray(input.styles) || input.styles.length > 12 || input.styles.some(s => typeof s !== 'string' || s.length > 40) || !Array.isArray(input.dislikes) || input.dislikes.length > 500 || input.dislikes.some(d => !Array.isArray(d) || d.length > 4 || d.some(x => typeof x !== 'string' || x.length > 240))) throw Error();
    const ids = new Set<string>();
    photos = input.items.map(g => {
      if (!g || typeof g.id !== 'string' || !/^[\w:-]{1,240}$/.test(g.id) || ids.has(g.id) || !categories.includes(g.category) || g.excluded || typeof g.name !== 'string' || g.name.length > 120 || typeof g.image !== 'string') throw Error();
      ids.add(g.id);
      const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(g.image);
      if (!match || match[1].length > 210_000) throw Error();
      return Buffer.from(match[1], 'base64');
    });
    if ((input.anchor && !ids.has(input.anchor)) || (input.productId && !ids.has(input.productId))) throw Error();
  } catch {
    return fail(400, '분석할 옷 또는 사진을 확인해주세요.');
  }
  let modelMs: number | undefined;
  let sentAt: number | undefined;
  const report = (outcome: string, extra: Record<string, unknown> = {}) => {
    console.info('[wardrobe-compose]', JSON.stringify({ requestId, outcome, elapsedMs: Date.now()-started, modelMs: modelMs ?? (sentAt === undefined ? undefined : Date.now()-sentAt), images: input.items.length, mode: input.productId ? 'purchase' : 'outfit', ...extra }));
  };
  try {
    const weather = selectionWeather(input.weather);
    const guide = designGuide();
    const guidance = compositionGuidance();
    const requestedMood = normalizedMood(input);
    const hasMood = input.moods !== undefined || input.moodNote !== undefined;
    const ids = new Set(input.items.map(g=>g.id));
    const activity = Array.isArray(input.activity) ? input.activity.slice(0,24).flatMap(row => {
      if (!row || !Array.isArray(row.ids) || row.ids.length < 2 || row.ids.length > 4 ||
          new Set(row.ids).size !== row.ids.length || !row.ids.every(id=>ids.has(id))) return [];
      return [{ids: row.ids, liked: row.liked === true, wornDays: row.wornDays === 2 ? 2 : row.wornDays === 1 ? 1 : 0, contextual: row.contextual === true}];
    }) : [];
    const aliases = input.items.map((_,i)=>'g'+(i+1));
    const modelIds = new Map(input.items.map((g,i)=>[g.id,aliases[i]]));
    const realIds = new Map(input.items.map((g,i)=>[aliases[i],g.id]));
    const labels = new Map(input.items.map((g,i)=>[aliases[i],g.name.trim().replace(/\bg\d+\b/gi, g.category) || g.category]));
    const content: unknown[] = [];
    for (const [i, g] of input.items.entries()) {
      const confirmed = (k: 'type'|'color'|'pattern'|'sleeve') => g.reviewed && !g.uncertainFields?.includes(k) ? g[k] : undefined;
      request.signal.throwIfAborted();
      content.push({ text: JSON.stringify({ id: aliases[i], category: g.category, type: confirmed('type'), color: confirmed('color'), pattern: confirmed('pattern'), sleeve: confirmed('sleeve') }) }, await bedrockImage(photos[i]));
    }
    const principles = guide.reviewedPrinciples.map(p=>({
      id:p.id, rule:p.paraphrase, aspects:guide.criteria.find(c=>c.id===p.criterionId)?.aspects ?? [],
    }));
    content.push({ text: JSON.stringify({
      weather, occasion:hasMood?undefined:input.occasion, required:modelIds.get(input.productId || input.anchor || ''),
      purchase:!!input.productId,
      excludedCombinations:input.dislikes.filter(row=>row.every(id=>modelIds.has(id))).map(row=>row.map(id=>modelIds.get(id))),
      preferences:input.styles, exactCombinationPreferences:activity.map(row=>({...row,ids:row.ids.map(id=>modelIds.get(id))})),
      principles, sourceCards: guidance.sourceCards, requestedMood:hasMood?requestedMood:undefined,
    }) });
    const id = choice(aliases);
    const schema = obj({
      summary:str(180),
      looks:array(obj({
        ids:array(id,4,2), reason:str(100), benefit:str(90),
        principle:choice(principles.map(p=>p.id)),
        facts:array(obj({id,aspect:choice(['color','pattern','shape','texture']),text:str(70)}),3,2),
      }),4),
      overlaps:array(obj({id,similarity:str(105),difference:{type:"string",maxLength:105}}),input.productId ? 4 : 0),
    });
    sentAt = Date.now();
    const { value, usage } = await bedrockJson(
      guidance.system + (hasMood?'\n'+moodInstructions:''),
      content, schema, 5200, request.signal,
    );
    modelMs = Date.now()-sentAt;
    const {result,issues} = recoverComposition(decodeModelIds(value, realIds, labels), input);
    report(issues.length ? 'partial' : 'ok', { accepted:result.outfits.length, overlaps:result.overlapIds.length, modelOverlapRows:Array.isArray((value as {overlaps?:unknown}|null)?.overlaps) ? (value as {overlaps:unknown[]}).overlaps.length : undefined, issues, outputTokens:usage.outputTokens });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (request.signal.aborted) {
      report('cancelled');
      return fail(499, '요청이 취소됐어요.');
    }
    if (e instanceof CompositionValidationError) report('response_invalid', {issues:e.issues});
    else if (e instanceof BedrockError) {
      const reason = e.diagnosticCode ?? 'provider_config';
      report(reason);
      if (reason === 'provider_timeout') return fail(504, 'Claude 응답이 오래 걸려 분석을 중단했어요. 원할 때 다시 시도해주세요.', 'COMPOSE_TIMEOUT');
      if (reason === 'output_limit') return fail(502, '응답이 길어 분석을 마치지 못했어요. 다시 시도해주세요.', 'COMPOSE_OUTPUT_LIMIT');
      if (reason === 'provider_throttle') return fail(429, 'Claude 요청이 몰렸어요. 잠시 후 다시 시도해주세요.', 'COMPOSE_BUSY');
      if (reason === 'image_decode') return fail(400, '분석할 사진을 읽지 못했어요.', 'COMPOSE_PHOTO');
      if (reason === 'provider_auth' || reason === 'provider_config' || reason === 'provider_http' || reason === 'provider_network')
        return fail(503, '지금은 Claude에 연결하지 못했어요. 잠시 후 다시 시도해주세요.', 'COMPOSE_PROVIDER');
    } else report('unexpected');
    return fail(502, '코디 결과나 사진 근거를 확인하지 못했어요. 다시 시도해주세요.', 'COMPOSE_INVALID');
  }
}
