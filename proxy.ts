import { NextRequest, NextResponse } from 'next/server';
import { reviewerDemoMode, blockReviewerApi } from './lib/release-mode';
export function proxy(request: NextRequest) {
  if (!reviewerDemoMode()) return NextResponse.next();
  const pathname = request.nextUrl.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) return blockReviewerApi()!;
  if (
    pathname === '/' ||
    pathname === '/icon.svg' ||
    pathname.startsWith('/_next/static/') ||
    pathname === '/_next/webpack-hmr'
  )
    return NextResponse.next();
  // No legacy apparel, image optimizer, configurable photo root or other public file.
  if (pathname.startsWith('/_next/') || pathname.startsWith('/clothes/') || pathname.includes('.'))
    return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.redirect(new URL('/', request.url));
}
export const config = { matcher: '/:path*' };
