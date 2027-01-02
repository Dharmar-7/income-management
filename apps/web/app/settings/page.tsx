import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppearanceSetting from './AppearanceSetting';
import ReportSettings from './ReportSettings';
import EmergencyModeSetting from './EmergencyModeSetting';
import JobFinderSetting from './JobFinderSetting';
import AppNav from '@/components/AppNav';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-2xl mx-auto py-8 px-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-8">Settings</h1>
        <AppearanceSetting />
        <ReportSettings />
        <EmergencyModeSetting />
        <JobFinderSetting />
      </div>
    </main>
  );
}
