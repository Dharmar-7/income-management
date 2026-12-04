import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import AtsView from './AtsView';

export const metadata = { title: 'ATS Check' };

type Params = Promise<{ title?: string | string[]; jd?: string | string[] }>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export default async function AtsPage({ searchParams }: { searchParams: Params }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Prefill from a job's "Check my fit", e.g. /ats?title=…&jd=…
  const { title, jd } = await searchParams;

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-3xl mx-auto px-6 py-8">
        <AtsView initialTitle={first(title)} initialJd={first(jd)} />
      </div>
    </main>
  );
}
