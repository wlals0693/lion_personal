import type { Garment, Category } from './types';
import { outfitCandidates } from './outfit-evaluation';
export type ClosetReadiness = { message: string; href: string; action: string };
// Explain the existing candidate rules; this does not add an outfit/score or a model call.
export function closetReadiness(items: Garment[], anchor?: string): ClosetReadiness | null {
  const fixed = items.find((g) => g.id === anchor);
  if (anchor && !fixed)
    return {
      message: '고정한 옷을 옷장에서 찾을 수 없어요. 고정을 해제하고 다른 옷을 선택해주세요.',
      href: '/outfits',
      action: '고정 해제하기',
    };
  if (fixed?.excluded)
    return {
      message: `${fixed.name}은 추천 제외 중이에요. 이 옷의 추천 제외를 해제하거나 고정을 바꿔주세요.`,
      href: `/wardrobe/${encodeURIComponent(fixed.id)}`,
      action: '고정한 옷 확인하기',
    };
  if (outfitCandidates(items, '일상·산책', anchor, 0, 1).length) return null;
  const active = items.filter((g) => !g.excluded);
  let routes: Category[][] = [
    ['상의', '하의', '신발'],
    ['원피스', '신발'],
  ];
  if (fixed && ['상의', '하의'].includes(fixed.category)) routes = [routes[0]];
  if (fixed?.category === '원피스') routes = [routes[1]];
  const missing = routes.map((route) => route.filter((c) => !active.some((g) => g.category === c)));
  const names = [...new Set(missing.flat())];
  const excluded = names.filter((c) => items.some((g) => g.category === c && g.excluded));
  const options = missing.map((cs) => cs.join('·')).join(' 또는 ');
  return {
    message: excluded.length
      ? `등록한 ${excluded.join('·')} 항목이 모두 추천 제외 중이에요. 추천 제외를 해제하거나 ${options} 등록을 확인해주세요.`
      : `${options} 등록이 필요해요. ${fixed ? '고정한 옷과 함께 입을 ' : ''}해당 종류를 옷장에 등록해주세요.`,
    href: excluded.length ? '/wardrobe' : '/wardrobe/new',
    action: excluded.length
      ? '옷장 추천 제외 확인하기'
      : `${missing.length === 1 && missing[0].length === 1 ? missing[0][0] : '필요한 옷'} 등록하기`,
  };
}
