// Entirely synthetic inventory; placeholder PNG, not a private/sample photo pack.
import type { Garment } from '../../lib/types';
export function coverageCloset() {
  const make = (id: string, category: Garment['category'], color: string): Garment => ({
    id,
    name: id,
    category,
    color,
    type: category === '상의' ? 'shirt' : category === '하의' ? 'trousers' : 'sneakers',
    style: '캐주얼',
    source: 'upload',
    createdAt: '2026-12-12',
    excluded: false,
    image:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG1sAAAAASUVORK5CYII=',
  });
  return [
    make('coverage-top', '상의', '네이비'),
    make('coverage-bottom', '하의', '차콜'),
    ...Array.from({ length: 36 }, (_, i) =>
      make(
        i === 35 ? 'new-bright-shoe' : `old-warm-shoe-${i}`,
        '신발',
        i === 35 ? '화이트' : '브라운',
      ),
    ),
  ];
}
