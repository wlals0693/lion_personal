// No merchant origin has been reviewed/approved. Empty = disabled; no user-set origin/env override.
// Isolated offline browser harness may replace ONLY its staged copy with a synthetic shop.
export const PRODUCT_SHOPS: readonly {
  id: string;
  origin: string;
  locale: string;
  imagePrefix: string;
}[] = [];
