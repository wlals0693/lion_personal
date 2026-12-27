// Generated diagrams only, no photos or external assets. Capture ambiguity rehearsal, NOT model-quality evidence.
import sharp from 'sharp';
export async function purchaseCaptureFixtures(): Promise<Record<string, Buffer>> {
  const wrap = (body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="420"><rect width="480" height="420" fill="#f4f3ef"/>${body}<text x="16" y="405" font-size="13">SYNTHETIC REHEARSAL / NOT A REAL PRODUCT</text></svg>`;
  const shirt = (x: number, color = '#917cb0') =>
    `<path transform="translate(${x} 30)" d="M45 30 L65 20 L95 20 L115 30 L145 65 L120 85 L110 70 L110 220 L50 220 L50 70 L40 85 L15 65 Z" fill="${color}" stroke="#444"/><path transform="translate(${x} 30)" d="M65 20 L80 42 L95 20 M80 42 L80 220" fill="none" stroke="#555"/>`;
  const definitions = {
    'single-option-capture': wrap(
      shirt(40) +
        `<text x="240" y="60" font-size="18">OPTION: IVORY / M</text><text x="240" y="90" font-size="15">not photo colour evidence</text><rect x="240" y="130" width="40" height="40" fill="#eeeecc"/><rect x="300" y="130" width="40" height="40" fill="#243758"/>`,
    ),
    'person-outfit-ambiguous': wrap(
      `<circle cx="240" cy="58" r="28" fill="#bbb"/>` +
        shirt(160) +
        `<path d="M210 275 L270 275 L290 370 L250 370 L240 305 L230 370 L190 370 Z" fill="#454545"/><text x="20" y="30">multiple worn items / no target</text>`,
    ),
    'multiple-products': wrap(
      shirt(30) +
        shirt(260, '#334c72') +
        `<text x="60" y="320" font-size="20">two equal products / no target</text>`,
    ),
  };
  return Object.fromEntries(
    await Promise.all(
      Object.entries(definitions).map(async ([name, svg]) => [
        name,
        await sharp(Buffer.from(svg)).png().toBuffer(),
      ]),
    ),
  );
}
