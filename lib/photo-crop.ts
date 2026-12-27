export type CropSelection = { x: number; y: number; width: number; height: number };
export function cropPixelRect(r: CropSelection, width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 900 ||
    height > 900
  )
    throw Error('이미지 처리 범위를 넘었어요. 다른 사진을 선택해주세요.');
  if (
    [r.x, r.y, r.width, r.height].some((v) => !Number.isFinite(v)) ||
    r.x < 0 ||
    r.y < 0 ||
    r.width <= 0 ||
    r.height <= 0 ||
    r.x + r.width > 100 ||
    r.y + r.height > 100
  )
    throw Error('사진 안에서 가로·세로 크기가 있는 영역을 선택해주세요.');
  const x = Math.floor((width * r.x) / 100),
    y = Math.floor((height * r.y) / 100),
    right = Math.floor((width * (r.x + r.width)) / 100),
    bottom = Math.floor((height * (r.y + r.height)) / 100);
  if (right - x < 16 || bottom - y < 16)
    throw Error('선택 영역이 너무 작아요. 16픽셀 이상으로 넓혀주세요.');
  return { x, y, width: right - x, height: bottom - y };
}
export async function cropPhoto(source: string, selection: CropSelection) {
  if (!/^data:image\/(?:jpeg|png|webp);base64,/.test(source) || source.length > 16 * 1024 * 1024)
    throw Error('브라우저에 준비된 사진만 자를 수 있어요.');
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(Error('사진을 열지 못했어요.'));
    im.src = source;
  });
  const bounds = cropPixelRect(selection, image.naturalWidth, image.naturalHeight),
    canvas = document.createElement('canvas');
  canvas.width = bounds.width;
  canvas.height = bounds.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('이 브라우저에서 자르기를 사용할 수 없어요.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    image,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    0,
    0,
    bounds.width,
    bounds.height,
  );
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (v) => (v ? resolve(v) : reject(Error('자른 사진을 만들지 못했어요.'))),
      'image/jpeg',
      0.9,
    ),
  );
  if (!blob.size || blob.size > 12 * 1024 * 1024) throw Error('자른 사진의 크기를 확인해주세요.');
  return {
    file: new File([blob], 'purchase-crop.jpg', { type: 'image/jpeg' }),
    image: canvas.toDataURL('image/jpeg', 0.9),
    bounds,
  };
}
