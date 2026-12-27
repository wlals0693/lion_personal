// Synthetic presentation references, not model judgments or genuine wear/preferences.
import type { Garment, Outfit } from '../../lib/types';
export function presentationCase(kind: 'navy' | 'school') {
  const shoeNames =
    kind === 'navy' ? ['브라운 스니커즈', '화이트 스니커즈'] : ['블랙 레이스업', '화이트 운동화'];
  const names =
    kind === 'navy'
      ? ['네이비 흰 띠 상의', '워싱 블루 하의', ...shoeNames]
      : ['화이트 상의', '블랙 팬츠', ...shoeNames];
  const colors =
    kind === 'navy' ? ['네이비', '블루', '브라운', '화이트'] : ['화이트', '블랙', '블랙', '화이트'];
  const fills =
    kind === 'navy'
      ? ['#14233d', '#6b829c', '#895b36', '#eeeeee']
      : ['#eeeeee', '#222222', '#222222', '#eeeeee'];
  const items: Garment[] = names.map((name, i) => ({
    id: `presentation-${kind}-${i}`,
    name,
    category: i === 0 ? '상의' : i === 1 ? '하의' : '신발',
    type:
      i === 0
        ? 'shirt'
        : i === 1
          ? 'trousers'
          : i === 2 && kind === 'school'
            ? 'dress_shoes'
            : 'sneakers',
    color: colors[i],
    style: '캐주얼',
    source: 'upload',
    createdAt: '2026-12-13',
    excluded: false,
    image:
      'data:image/svg+xml;base64,' +
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="100"><rect width="80" height="100" fill="${fills[i]}"/><path d="M5 30H75" stroke="#ddd" stroke-width="8"/></svg>`,
      ).toString('base64'),
  }));
  const outfits: Outfit[] = [2, 3].map((i) => ({
    id: 'outfit:' + [items[0].id, items[1].id, items[i].id].join(':'),
    itemIds: [items[0].id, items[1].id, items[i].id],
    occasion: kind === 'navy' ? '일상·산책' : '출근·등교',
    title: '합성 비교 코디',
  }));
  return {
    kind,
    items,
    outfits,
    referenceContext:
      kind === 'school'
        ? '등교에서 흰 운동화 선호라는 사용자 참고 라벨; 저장된 좋아요·싫어요·착용 아님'
        : '두 신발 모두 가능하다는 사용자 참고 라벨; 모델 판정 아님',
  };
}
