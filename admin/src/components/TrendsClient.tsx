'use client';

import { useState, useMemo } from 'react';
import type { DailyDAUSplit, DailyWorkoutSplit, DailyCount } from '@/lib/queries';
import DAUChart from './DAUChart';
import WorkoutsChart from './WorkoutsChart';
import SignupsChart from './SignupsChart';
import EventsChart from './EventsChart';

type Range = { label: string; days: number };

const RANGES: Range[] = [
  { label: '1M', days: 30 },
  { label: '3M', days: 90 },
  { label: '6M', days: 180 },
  { label: '1Y', days: 365 },
];

function rangeLabel(days: number): string {
  if (days <= 30) return 'Last 30 Days';
  if (days <= 90) return 'Last 3 Months';
  if (days <= 180) return 'Last 6 Months';
  return 'Last 12 Months';
}

function sliceToDays<T extends { date: string }>(data: T[], days: number): T[] {
  if (data.length <= days) return data;
  return data.slice(-days);
}

type Props = {
  dau: DailyDAUSplit[];
  workouts: DailyWorkoutSplit[];
  signups: DailyCount[];
  events: DailyCount[];
};

export default function TrendsClient({ dau, workouts, signups, events }: Props) {
  const [days, setDays] = useState(30);
  const label = rangeLabel(days);

  const slicedDau = useMemo(() => sliceToDays(dau, days), [dau, days]);
  const slicedWorkouts = useMemo(() => sliceToDays(workouts, days), [workouts, days]);
  const slicedSignups = useMemo(() => sliceToDays(signups, days), [signups, days]);
  const slicedEvents = useMemo(() => sliceToDays(events, days), [events, days]);

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
          Trends
        </h2>
        <div className="flex items-center gap-1 rounded-lg border border-gray-800 bg-gray-900 p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.days}
              onClick={() => setDays(r.days)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                days === r.days
                  ? 'bg-gray-700 text-white'
                  : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <section className="mb-4">
        <DAUChart data={slicedDau} label={label} />
      </section>
      <section className="mb-4">
        <WorkoutsChart data={slicedWorkouts} label={label} />
      </section>
      <section className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SignupsChart data={slicedSignups} label={label} />
        <EventsChart data={slicedEvents} label={label} />
      </section>
    </>
  );
}
