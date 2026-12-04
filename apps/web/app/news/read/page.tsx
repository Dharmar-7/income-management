import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import ReaderView from './ReaderView';

export const metadata = { title: 'Read article' };

type Params = { url?: string | string[]; title?: string | string[]; source?: string | string[]; summary?: string | string[]; from?: string | string[] };
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

export default async function NewsReadPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  const p = await searchParams;
  const fromRaw = one(p.from);
  const from = fromRaw === 'saved' || fromRaw === 'watchlist' ? fromRaw : 'news';

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-3xl mx-auto px-6 py-8">
        <ReaderView
          key={one(p.url) ?? ''}
          url={one(p.url)}
          title={one(p.title)}
          source={one(p.source)}
          summary={one(p.summary)}
          from={from}
        />
      </div>
    </main>
  );
}
