'use client';

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import type { DailyWorkoutSplit } from '@/lib/queries';

type Props = { data: DailyWorkoutSplit[]; label?: string };

const LEGEND_LABELS: Record<string, string> = {
  returning_started: 'Returning Started',
  new_started: 'New Started',
  returning_completed: 'Returning Completed',
  new_completed: 'New Completed',
};

export default function WorkoutsChart({ data, label = 'Last 30 Days' }: Props) {
  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900 p-5">
      <h2 className="mb-4 text-sm font-medium text-gray-400">
        Workouts — {label}
      </h2>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
            <XAxis
              dataKey="date"
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              tickFormatter={(v: string) => v.slice(5)}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#1f2937',
                border: '1px solid #374151',
                borderRadius: 8,
                fontSize: 13,
              }}
              labelStyle={{ color: '#d1d5db' }}
              formatter={(value: number, name: string) => [
                value,
                LEGEND_LABELS[name] ?? name,
              ]}
            />
            <Legend
              wrapperStyle={{ fontSize: 12, color: '#9ca3af' }}
              formatter={(value: string) => LEGEND_LABELS[value] ?? value}
            />
            <Bar
              dataKey="returning_started"
              stackId="started"
              fill="#b45309"
              fillOpacity={0.5}
            />
            <Bar
              dataKey="new_started"
              stackId="started"
              fill="#f59e0b"
              radius={[3, 3, 0, 0]}
            />
            <Bar
              dataKey="returning_completed"
              stackId="completed"
              fill="#047857"
              fillOpacity={0.5}
            />
            <Bar
              dataKey="new_completed"
              stackId="completed"
              fill="#10b981"
              radius={[3, 3, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
