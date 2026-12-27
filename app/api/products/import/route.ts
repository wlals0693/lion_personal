import { verifyAiSession } from '@/lib/ai-auth';
import { blockReviewerApi } from '@/lib/release-mode';
import { PRODUCT_SHOPS } from '@/lib/product-shops';
import { productImportHandler } from '@/lib/shopify-product';
export async function POST(request: Request) {
  const blocked = blockReviewerApi();
  if (blocked) return blocked;
  // Disabled registry returns before body or Auth network. Future enabled stores reuse verified identity.
  if (PRODUCT_SHOPS.length) {
    const denied = await verifyAiSession(request);
    if (denied) return denied;
  }
  return productImportHandler(PRODUCT_SHOPS, fetch)(request);
}
