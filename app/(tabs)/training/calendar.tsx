/**
 * Legacy calendar route — redirects to Activity with the Calendar tab open.
 */

import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { activityCalendarHref } from '../../../src/navigation/activityRoutes';

export default function CalendarRedirect() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    date?: string;
    highlight?: string;
    from?: string;
    kind?: string;
  }>();

  useEffect(() => {
    router.replace(
      activityCalendarHref({
        date: params.date,
        highlight: params.highlight,
        from: params.from,
        kind: params.kind,
      }) as any,
    );
  }, [params.date, params.highlight, params.from, params.kind, router]);

  return null;
}
