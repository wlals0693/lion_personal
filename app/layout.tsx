import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StoreProvider } from '@/components/store';
import { connection } from 'next/server';
import { reviewerDemoMode } from '@/lib/release-mode';
import './globals.css';
const liveMetadata: Metadata = {
  title: 'STYLAI 스타일아이 — 나의 AI 옷장',
  description:
    '내 옷의 가능성을 발견하는 AI 디지털 옷장 체험. 등록부터 코디, 착용 기록과 구매 분석까지.',
  icons: { icon: '/icon.svg' },
};
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return reviewerDemoMode()
    ? {
        title: 'STYLAI · 합성 리뷰어 데모',
        description:
          '합성 그림과 고정된 모의 결과입니다. 실제 AI 호출이나 개인 사진 연결은 없습니다.',
        icons: { icon: '/icon.svg' },
      }
    : liveMetadata;
}
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const reviewer = reviewerDemoMode();
  return (
    <html lang="ko">
      <body>
        <a className="skip-link" href="#main-content">
          본문으로 건너뛰기
        </a>
        {reviewer ? (
          children
        ) : (
          <StoreProvider>
            <Suspense fallback={<div className="boot-loading">옷장을 준비하고 있어요…</div>}>
              {children}
            </Suspense>
          </StoreProvider>
        )}
      </body>
    </html>
  );
}
