// No live shopping origin has been verified. Never fetch arbitrary URLs.
export function productLinkNotice(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password)
      return '공개 HTTPS 상품 링크만 지원 대상이에요. 지금은 상품 캡처를 첨부해주세요.';
  } catch {
    return '올바른 상품 링크를 확인하거나 상품 캡처를 첨부해주세요.';
  }
  return '현재 검증된 쇼핑몰 링크 연동이 없어 페이지를 읽지 않아요. 상품 캡처를 첨부해주세요.';
}
