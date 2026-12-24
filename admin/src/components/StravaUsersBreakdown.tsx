'use client';

import { useState } from 'react';
import type { StravaUser } from '@/lib/queries';

type Props = { data: StravaUser[] };

const PAGE_SIZE = 20;

function formatDate(value: string) {
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  });
}

export default function StravaUsersBreakdown({ data }: Props) {
  const [page, setPage] = useState(0);

  const totalPushes = data.reduce((sum, u) => sum + u.push_count, 0);
  const maxPushes = Math.max(1, ...data.map((u) => u.push_count));
  const totalPages = Math.max(1, Math.ceil(data.length / PAGE_SIZE));
  const pageData = data.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900 p-5">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-sm font-medium text-gray-400">
          Strava Pushes by User
        </h2>
        <p className="text-xs text-gray-500">
          {totalPushes.toLocaleString()} push{totalPushes !== 1 ? 'es' : ''} from{' '}
          {data.length} user{data.length !== 1 ? 's' : ''} · All time
        </p>
      </div>

      {data.length === 0 ? (
        <p className="text-sm text-gray-600">No users have connected Strava yet.</p>
      ) : (
        <>
          <div className="thin-scrollbar max-h-[480px] overflow-y-auto pr-1">
            <div className="space-y-2">
              {pageData.map((user, i) => {
                const pct = Math.round((user.push_count / maxPushes) * 100);
                const globalIndex = page * PAGE_SIZE + i;

                const details = [
                  user.athlete_name ? `Strava: ${user.athlete_name}` : null,
                  user.is_connected
                    ? user.connected_at && `Connected ${formatDate(user.connected_at)}`
                    : 'Disconnected',
                  `${user.pushes_period} in last 30 days`,
                  user.auto_push_count > 0 ? `${user.auto_push_count} auto` : null,
                  user.latest_push_at ? `Last push ${formatDate(user.latest_push_at)}` : null,
                ].filter(Boolean);

                return (
                  <div key={user.user_id}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-xs text-gray-300" title={user.user_id}>
                        {globalIndex + 1}. {user.display_name}
                      </span>
                      <span className="tabular-nums text-gray-400">
                        {user.push_count} push{user.push_count !== 1 ? 'es' : ''}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full rounded-full bg-gray-800">
                      <div
                        className="h-1.5 rounded-full bg-orange-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-0.5 text-[10px] text-gray-600">{details.join(' · ')}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-gray-800 pt-3">
              <p className="text-xs text-gray-500">
                Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, data.length)} of{' '}
                {data.length}
              </p>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage(0)}
                  disabled={page === 0}
                  className="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-800 disabled:cursor-default disabled:text-gray-700"
                >
                  First
                </button>
                <button
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={page === 0}
                  className="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-800 disabled:cursor-default disabled:text-gray-700"
                >
                  Prev
                </button>
                <span className="px-2 text-xs tabular-nums text-gray-400">
                  {page + 1} / {totalPages}
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={page === totalPages - 1}
                  className="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-800 disabled:cursor-default disabled:text-gray-700"
                >
                  Next
                </button>
                <button
                  onClick={() => setPage(totalPages - 1)}
                  disabled={page === totalPages - 1}
                  className="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-800 disabled:cursor-default disabled:text-gray-700"
                >
                  Last
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
