import { auth, currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import SummaryCards from './SummaryCards';
import CashCard from './CashCard';
import MonthlyChart from './MonthlyChart';
import CategoryChart from './CategoryChart';
import BudgetProgress from './BudgetProgress';
import SavingsCard from './SavingsCard';
import DashboardGreeting from './DashboardGreeting';
import NetWorthCard from './NetWorthCard';
import ProgressCard from './ProgressCard';
import Celebration from './Celebration';
import AppNav from '@/components/AppNav';
import BankBalanceChip from '@/components/BankBalanceChip';
import HabitsTodayCard from '@/components/HabitsTodayCard';
import OccasionsStrip from '@/components/OccasionsStrip';
import EmergencyModePanel from '@/components/EmergencyModePanel';

export const metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  const user = await currentUser();

  return (
    <main className="min-h-screen">
      <AppNav />
      {/* Confetti + a wish on your own birthday / anniversary (once a day) */}
      <Celebration firstName={user?.firstName ?? null} />

      <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <DashboardGreeting firstName={user?.firstName ?? null} />
          {/* Same place as on the phone: top-right of Home */}
          <BankBalanceChip />
        </div>

        {/* Emergency Mode — survival view leads the dashboard when switched on in Settings (as on the phone) */}
        <EmergencyModePanel />

        {/* Upcoming birthdays, anniversaries, festivals (next 30 days) */}
        <OccasionsStrip />

        {/* Summary cards — income, expenses, savings */}
        <SummaryCards />

        {/* Net worth (cash + investments) with its monthly trend */}
        <NetWorthCard />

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

        {/* Streak + badges, and the way into full reports */}
        <ProgressCard />
      </div>
    </main>
  );
}
