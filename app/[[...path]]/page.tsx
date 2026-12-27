import { Application } from '@/components/application';
import { connection } from 'next/server';
import { reviewerDemoMode } from '@/lib/release-mode';
import { PublicReviewerDemo } from '@/components/public-reviewer-demo';
export default async function Page() {
  await connection();
  return reviewerDemoMode() ? <PublicReviewerDemo /> : <Application />;
}
