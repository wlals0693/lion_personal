// Generic synthetic dimensions only: 10 tops, 2 optional layers, 1 bottom, 2 shoes.
// No private intake names, colors, file IDs or image content.
import type { Garment } from '../../lib/types';
export function layerCloset(): Garment[] {
  const make = (id: string, category: Garment['category'], color: string): Garment => ({
    id,
    name: '합성 ' + id,
    category,
    color,
    style: '캐주얼',
    image:
      'data:image/svg+xml;base64,' +
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="100"><rect width="80" height="100" fill="#8899aa"/></svg>',
      ).toString('base64'),
    excluded: false,
    source: 'upload',
    createdAt: '2026-12-13',
  });
  return [
    ...Array.from({ length: 10 }, (_, i) =>
      make('layer-top-' + i, '상의', ['화이트', '블랙', '그레이'][i % 3]),
    ),
    make('layer-outer-0', '아우터', '그레이'),
    make('layer-outer-1', '아우터', '화이트'),
    make('layer-bottom', '하의', '블랙'),
    make('layer-shoe-0', '신발', '화이트'),
    make('layer-shoe-1', '신발', '블랙'),
  ];
}
