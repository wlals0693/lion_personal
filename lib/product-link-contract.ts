import { PRODUCT_SHOPS } from './product-shops';
export type ProductShop = { id: string; origin: string; locale: string; imagePrefix: string };
export type ImportedProduct = {
  title: string;
  image: string;
  variants: { id: string; title: string; options: string[] }[];
  source: 'shopify-ajax';
  handle: string;
};
export function matchProductLink(value: string, shops: readonly ProductShop[] = PRODUCT_SHOPS) {
  try {
    if (value.includes('/../') || value.includes('/./')) return null;
    if (value.length > 1500 || value.trim() !== value || /[\\\s%]/.test(value)) return null;
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    )
      return null;
    const shop = shops.find((s) => s.origin === url.origin);
    if (
      !shop ||
      !/^https:\/\/[a-z0-9.-]+$/.test(shop.origin) ||
      /^(?:https:\/\/)?(?:localhost|\d|\[)/.test(shop.origin) ||
      !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?$/.test(shop.locale) ||
      !/^\/cdn\/shop\/files\/$/.test(shop.imagePrefix)
    )
      return null;
    const prefix = shop.locale + 'products/';
    if (!url.pathname.startsWith(prefix)) return null;
    const handle = url.pathname.slice(prefix.length);
    return /^[a-z0-9][a-z0-9-]{0,119}$/.test(handle) ? { shop, handle } : null;
  } catch {
    return null;
  }
}
