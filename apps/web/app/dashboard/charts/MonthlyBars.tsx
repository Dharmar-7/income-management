'use client';

// The recharts part of "Income vs Expenses", loaded lazily (next/dynamic).
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import ChartTooltip from '@/components/ChartTooltip';

function formatINRShort(value: number) {
  if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (value >= 1000) return `₹${(value / 1000).toFixed(0)}K`;
  return `₹${value}`;
}

export default function MonthlyBars({ data, onBar }: {
  data: { month: string; year: number; income: number; expenses: number }[];
  onBar?: (index: number, type: 'CREDIT' | 'DEBIT') => void;
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} barCategoryGap="30%">
        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
        <XAxis dataKey="month" tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={formatINRShort} tick={{ fontSize: 11 }} />
        <Tooltip content={<ChartTooltip />} />
        <Legend />
        <Bar dataKey="income" name="Income" fill="#10b981" radius={[6, 6, 0, 0]}
          cursor={onBar ? 'pointer' : undefined}
          onClick={onBar ? (_: unknown, i: number) => onBar(i, 'CREDIT') : undefined} />
        <Bar dataKey="expenses" name="Expenses" fill="#f43f5e" radius={[6, 6, 0, 0]}
          cursor={onBar ? 'pointer' : undefined}
          onClick={onBar ? (_: unknown, i: number) => onBar(i, 'DEBIT') : undefined} />
      </BarChart>
    </ResponsiveContainer>
  );
}
