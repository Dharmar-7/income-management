import { auth, currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import SummaryCards from './SummaryCards';
import CashCard from './CashCard';
import MonthlyChart from './MonthlyChart';
import CategoryChart from './CategoryChart';
import BudgetProgress from './BudgetProgress';
import SavingsCard from './SavingsCard';
import AppNav from '@/components/AppNav';
import BankBalanceChip from '@/components/BankBalanceChip';
import HabitsTodayCard from '@/components/HabitsTodayCard';
import OccasionsStrip from '@/components/OccasionsStrip';
import EmergencyModePanel from '@/components/EmergencyModePanel';

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  const user = await currentUser();

  return (
    <main className="min-h-screen">
      <AppNav />

      <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
              Welcome back, {user?.firstName ?? 'there'}!
            </h2>
            <p className="text-gray-500 dark:text-gray-400 mt-1">Here&apos;s your financial summary for this month.</p>
          </div>
          {/* Same place as on the phone: top-right of Home */}
          <BankBalanceChip />
        </div>

        {/* Emergency Mode — survival view leads the dashboard when switched on in Settings (as on the phone) */}
        <EmergencyModePanel />

        {/* Upcoming birthdays, anniversaries, festivals (next 30 days) */}
        <OccasionsStrip />

        {/* Summary cards — income, expenses, savings */}
        <SummaryCards />

        {/* Cash in Hand + Investments row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          <CashCard />
          <SavingsCard />
          <HabitsTodayCard />
        </div>

        {/* Charts row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <MonthlyChart />
          <CategoryChart />
        </div>

        {/* Budget progress */}
        <BudgetProgress />
      </div>
    </main>
  );
}
