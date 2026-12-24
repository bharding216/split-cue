'use client';

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import type { DailyDAUSplit } from '@/lib/queries';

type Props = { data: DailyDAUSplit[]; label?: string };

export default function DAUChart({ data, label = 'Last 30 Days' }: Props) {
  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900 p-5">
      <h2 className="mb-4 text-sm font-medium text-gray-400">
        Daily Active Devices — {label}
      </h2>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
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
                name === 'returning_devices' ? 'Returning' : 'New',
              ]}
            />
            <Legend
              wrapperStyle={{ fontSize: 12, color: '#9ca3af' }}
              formatter={(value: string) =>
                value === 'returning_devices' ? 'Returning' : 'New'
              }
            />
            <Area
              type="monotone"
              dataKey="returning_devices"
              stackId="dau"
              stroke="#7c3aed"
              fill="#7c3aed"
              fillOpacity={0.3}
              strokeWidth={1.5}
            />
            <Area
              type="monotone"
              dataKey="new_devices"
              stackId="dau"
              stroke="#34d399"
              fill="#34d399"
              fillOpacity={0.5}
              strokeWidth={1.5}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
