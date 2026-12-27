// Generated test diagrams, not customer photos and not the frozen A/B inventory.
import sharp from 'sharp';
import type { Garment } from '../../lib/types';
export async function sparseCloset(): Promise<Garment[]> {
  const specs = [
    [
      'own_lilac_shirt',
      '라일락 버튼 셔츠',
      '상의',
      '퍼플',
      'shirt',
      '#ada0c5',
      'M45 30 L65 20 L95 20 L115 30 L145 65 L120 85 L110 70 L110 155 L50 155 L50 70 L40 85 L15 65 Z',
    ],
    [
      'own_stone_chino',
      '스톤 스트레이트 팬츠',
      '하의',
      '베이지',
      'trousers',
      '#c6b89d',
      'M45 25 L115 25 L125 155 L88 155 L80 80 L72 155 L35 155 Z',
    ],
    [
      'own_wine_loafers',
      '와인 로퍼',
      '신발',
      '레드',
      'dress_shoes',
      '#773e47',
      'M20 95 Q25 55 65 65 L90 85 Q125 75 145 120 L140 140 L20 140 Z',
    ],
  ] as const;
  return Promise.all(
    specs.map(async ([id, name, category, color, type, fill, d]) => ({
      id,
      name,
      category,
      color,
      type,
      style: '클래식',
      excluded: false,
      source: 'upload',
      createdAt: '2026-12-12',
      image:
        'data:image/png;base64,' +
        (
          await sharp(
            Buffer.from(
              `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="180"><rect width="160" height="180" fill="#efede7"/><path d="${d}" fill="${fill}" stroke="#555"/><text x="80" y="172" text-anchor="middle" font-size="10">SYNTHETIC TEST</text></svg>`,
            ),
          )
            .png()
            .toBuffer()
        ).toString('base64'),
    })),
  );
}
