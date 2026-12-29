import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';

export const metadata = { title: 'LeetCode Journey' };

// The journey is a self-contained static page (public/learn/leetcode-journey.html)
// so the phone can open the exact same file; here it's framed inside the app nav.
export default async function LearnPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen flex flex-col">
      <AppNav />
      <iframe
        src="/learn/leetcode-journey.html"
        title="LeetCode Journey"
        className="w-full flex-1 border-0 min-h-[85vh]"
      />
    </main>
  );
}
