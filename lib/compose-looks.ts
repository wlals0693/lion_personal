import type { Garment, Outfit } from './types';
import { designGuide } from './design-grounding';
import { excludedPurchaseDefault } from './purchase-selection';
import { hasUnverifiableClaim, isGenericDesignStatement } from './explanation-policy';

export const composeByteLimit = 4_400_000;
export const composeImageLimit = 20;
export type ComposeInput = {
  moods?: string[];
  moodNote?: string;
  weather?: import('./current-weather').OutfitWeather | null;
  items: Garment[];
  occasion: string;
  anchor?: string;
  productId?: string;
  dislikes: string[][];
  styles: string[];
  activity?: { ids: string[]; liked: boolean; wornDays: number; contextual?: boolean }[];
  offset?: number;
};
export type PurchaseOverlap = { id: string; similarity: string; difference: string };
export type ComposeResult = { outfits: Outfit[]; summary: string; overlapIds: string[]; overlaps?: PurchaseOverlap[]; partial?: boolean; total: number; sent: number };
const key = (ids: string[]) => JSON.stringify([...ids].sort());
const safe = (s: unknown): s is string =>
  typeof s === 'string' && !!s.trim() && s.length <= 240 && !hasUnverifiableClaim(s);

type PairIssue = 'overlap_item' | 'overlap_category' | 'overlap_similarity' | 'overlap_difference';
function reviewOverlap(raw: unknown, items: ReadonlyMap<string,Garment>, product?: Garment):
  { match: PurchaseOverlap; differenceWithheld: boolean } | { issue: PairIssue } {
  const row = raw as Partial<PurchaseOverlap> | null;
  const owned = typeof row?.id === 'string' ? items.get(row.id) : undefined;
  if (!product || !owned || owned.excluded || owned.id === product.id) return {issue:'overlap_item'};
  if (owned.category !== product.category) return {issue:'overlap_category'};
  const similarity = row?.similarity;
  const categoryOnly = /^(?:두 옷(?:은|이| 모두)?|둘 다|양쪽 모두)?\s*(?:같은\s*)?(?:상의|하의|아우터|신발|원피스|카테고리|분류|종류)(?:여서|라서|라|이므로|입니다|이에요|예요|가 같아(?:서)?)?\s*(?:역할이\s*)?(?:겹쳐요|겹칩니다|같아요|비슷해요)?\s*[.!?]*$/;
  if (!safe(similarity) || isGenericDesignStatement(similarity) || categoryOnly.test(similarity.trim())) return {issue:'overlap_similarity'};
  const difference = row?.difference;
  // Unusable difference text does not disprove independently supported overlap.
  const usableDifference = safe(difference) && !isGenericDesignStatement(difference) && similarity.trim() !== difference.trim();
  return {match:{id:owned.id,similarity:similarity.trim(),difference:usableDifference ? difference.trim() : ''},differenceWithheld:difference !== '' && !usableDifference};
}

export function validateComposition(value: unknown, input: ComposeInput) {
  const v = value as {
    looks: { ids: string[]; reason: string; benefit: string; principle: string; facts: { id: string; aspect: 'color'|'pattern'|'shape'|'texture'; text: string }[] }[];
    summary: string;
    overlaps: PurchaseOverlap[];
  };
  if (!v || !safe(v.summary) || !Array.isArray(v.looks) || v.looks.length > 4 || !Array.isArray(v.overlaps) || v.overlaps.length > 4) throw Error('invalid composition');
  const items = new Map(input.items.map(g => [g.id, g]));
  const seen = new Set(input.dislikes.map(key));
  const guide = designGuide();
  const outfits = v.looks.map((look, rank): Outfit => {
    if (!look || !Array.isArray(look.ids) || look.ids.length < 2 || look.ids.length > 4 || look.ids.some(id => !items.has(id)) || seen.has(key(look.ids))) throw Error('invalid outfit IDs');
    const parts = look.ids.map(id => items.get(id)!);
    const slots = new Set(parts.map(g => g.category));
    const required = input.productId || input.anchor;
    if (slots.size !== parts.length || !slots.has('신발') || (slots.has('원피스') ? slots.has('상의') || slots.has('하의') : !slots.has('상의') || !slots.has('하의')) || (required && !look.ids.includes(required)) || (input.productId && excludedPurchaseDefault(parts))) throw Error('invalid outfit slots');
    seen.add(key(look.ids));
    const principle = guide.reviewedPrinciples.find(p => p.id === look.principle);
    const criterion = guide.criteria.find(c => c.id === principle?.criterionId);
    if (!principle || !criterion) throw Error('invalid outfit principle');
    if (!safe(look.reason) || !safe(look.benefit)) throw Error('invalid outfit text');
    if (!Array.isArray(look.facts) || look.facts.length < 2 || look.facts.length > 4 || look.facts.some(f => !f || !look.ids.includes(f.id) || !safe(f.text) || !criterion.aspects.includes(f.aspect)) || new Set(look.facts.map(f => f.id)).size < 2) throw Error('invalid outfit evidence');
    const source = { id: principle.sourceId, title: principle.sourceId === 'fit-design' ? 'The Museum at FIT' : 'Utah State University Extension', url: principle.url, locator: principle.locator };
    const order = ['상의','원피스','하의','신발','아우터'];
    const canonicalIds = [...parts].sort((a,b)=>order.indexOf(a.category)-order.indexOf(b.category)).map(g=>g.id);
    return {
      id: 'outfit:' + canonicalIds.join(':'), itemIds: canonicalIds, occasion: input.occasion, title: `코디 ${rank + 1}`,
      evaluation: {
        decision: 'recommend', visual: 'cohesive', context: 'suitable', selectionRank: rank + 1, groundingStatus: 'linked',
        observations: look.facts.map((fact, i) => ({id: String(i), itemId: fact.id, aspect: fact.aspect, fact: fact.text})),
        contextReason: look.benefit, limitations: ['사진으로 실제 착용을 확인하지 않았어요.'],
        reasons: [{ aspect: look.facts[0].aspect, observation: look.reason, evidence: look.facts.map(f => items.get(f.id)!.name + ' · ' + f.text).join(' / '), itemIds: [...new Set(look.facts.map(f => f.id))], evidenceIds: look.facts.map((_, i) => String(i)), criterionId: criterion.id, principle: principle.paraphrase, sources: [source] }],
      },
    };
  });
  const product = input.productId ? items.get(input.productId) : undefined;
  const overlapIds = v.overlaps.map(row => {
    const pair = reviewOverlap(row, items, product);
    if ('issue' in pair || pair.differenceWithheld) throw Error('invalid overlap');
    return pair.match.id;
  });
  if (new Set(overlapIds).size !== overlapIds.length) throw Error('duplicate overlap');
  return { outfits, summary: v.summary, overlapIds };
}


export type CompositionIssue = 'envelope' | 'summary' | 'outfit_ids' | 'outfit_slots' |
  'outfit_principle' | 'outfit_text' | 'outfit_facts' | PairIssue | 'overlap_duplicate';
export class CompositionValidationError extends Error {
  constructor(readonly issues: CompositionIssue[]) {
    super('Invalid composition');
  }
}

/** Keep independent validated rows in model order. Never complete rejected rows using heuristics. */
export function recoverComposition(value: unknown, input: ComposeInput) {
  const v = value as { summary?: unknown; looks?: unknown[]; overlaps?: unknown[] } | null;
  if (!v || !Array.isArray(v.looks) || v.looks.length > 4 ||
      !Array.isArray(v.overlaps) || v.overlaps.length > 4)
    throw new CompositionValidationError(['envelope']);
  const issues: CompositionIssue[] = [];
  if (!safe(v.summary)) issues.push('summary');
  const placeholder = '사진 근거를 확인한 결과만 보여드려요.';
  const outfits: Outfit[] = [];
  const seen = [...input.dislikes];
  const items = new Map(input.items.map(g => [g.id,g]));
  const product = input.productId ? items.get(input.productId) : undefined;
  for (const row of v.looks) {
    try {
      const [outfit] = validateComposition({looks:[row], summary:placeholder, overlaps:[]}, {...input, dislikes:seen}).outfits;
      seen.push(outfit.itemIds);
      const rank = outfits.length + 1;
      outfit.title = `코디 ${rank}`;
      outfit.evaluation!.selectionRank = rank;
      outfits.push(outfit);
    } catch (error) {
      const reason = (error as Error).message;
      if (reason === 'invalid outfit IDs') issues.push('outfit_ids');
      else if (reason === 'invalid outfit slots') issues.push('outfit_slots');
      else if (reason === 'invalid outfit principle') issues.push('outfit_principle');
      else if (reason === 'invalid outfit text') issues.push('outfit_text');
      else issues.push('outfit_facts');
    }
  }
  const overlaps: PurchaseOverlap[] = [];
  for (const raw of v.overlaps) {
    const pair = reviewOverlap(raw, items, product);
    if ('issue' in pair) {issues.push(pair.issue);continue;}
    if (overlaps.some(o=>o.id===pair.match.id)) {issues.push('overlap_duplicate');continue;}
    if (pair.differenceWithheld) issues.push('overlap_difference');
    overlaps.push(pair.match);
  }
  // Same analysis image is direct evidence, even if the model omits an item or its subtype tag differs.
  const exactPhotoMatches = product?.image ? input.items.filter(g =>
    g.id !== product.id && !g.excluded && g.category === product.category && g.image === product.image,
  ) : [];
  const exactIds = new Set(exactPhotoMatches.map(g => g.id));
  const distinctMatches = overlaps.filter(row => !exactIds.has(row.id));
  const combined = [...exactPhotoMatches.map(g => ({
    id:g.id, similarity:'같은 사진이라 사진에 보이는 색·무늬·형태가 겹쳐요.', difference:'',
  })), ...distinctMatches].slice(0, 4);
  if (!outfits.length && !combined.length && issues.length)
    throw new CompositionValidationError(issues);
  const partial = issues.length > 0;
  const summary = safe(v.summary) && !issues.some(issue => issue.startsWith('overlap_')) ?
    v.summary.trim() : placeholder;
  const purchaseSummary = exactPhotoMatches.length ? (distinctMatches.length
    ? '같은 사진이 등록된 옷과, 쓰임이 겹친다고 판단한 옷을 함께 보여드려요.'
    : '같은 사진이 이미 옷장에 등록돼 있어요.') : summary;
  return { result: { outfits, summary:purchaseSummary, overlapIds:combined.map(o=>o.id), overlaps:combined, partial }, issues };
}
