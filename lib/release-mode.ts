// Server-only control: never import into a client module or expose through NEXT_PUBLIC_.
export function reviewerDemoMode(env: Record<string, string | undefined> = process.env): boolean {
  if (env.WARDROBE_RELEASE_MODE === 'live') return false;
  if (env.WARDROBE_RELEASE_MODE !== undefined) return true; // typo/empty fail closed
  return env.NODE_ENV === 'production'; // development/test defaults stay unchanged
}
export function blockReviewerApi(): Response | null {
  return reviewerDemoMode()
    ? Response.json(
        {
          error: '공개 리뷰어 데모에서는 실제 분석과 개인 자료를 이용할 수 없어요.',
          mode: 'reviewer-demo',
          actualAi: false,
        },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      )
    : null;
}
