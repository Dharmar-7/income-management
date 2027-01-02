'use client';

// The recharts part of "Spending by Category", split out so recharts loads
// lazily (next/dynamic) instead of in the dashboard's first bundle.
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import ChartTooltip from '@/components/ChartTooltip';

export default function CategoryPie({ data, colors, onSlice }: {
  data: { name: string; value: number }[];
  colors: string[];
  onSlice?: (index: number) => void;
}) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <PieChart>
        <Pie
          data={data}
          cx="50%"
          cy="50%"
          innerRadius={50}
          outerRadius={90}
          paddingAngle={2}
          dataKey="value"
          stroke="none"
          onClick={onSlice ? (_: unknown, i: number) => onSlice(i) : undefined}
          style={onSlice ? { cursor: 'pointer' } : undefined}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={colors[i % colors.length]} />
          ))}
        </Pie>
        <Tooltip content={<ChartTooltip />} />
      </PieChart>
    </ResponsiveContainer>
  );
}
