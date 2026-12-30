/**
 * Legacy Workouts route — library and calendar now live on Activity.
 */

import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { activityHref } from '../../../src/navigation/activityRoutes';

export default function TrainingIndexRedirect() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    view?: string;
    filter?: string;
    date?: string;
    highlight?: string;
    from?: string;
    kind?: string;
  }>();

  useEffect(() => {
    const wantsCalendar =
      params.view === 'calendar' || !!params.date || !!params.highlight;
    router.replace(
      activityHref({
        view: wantsCalendar ? 'calendar' : undefined,
        filter: params.filter === 'pinned' ? params.filter : undefined,
        date: params.date,
        highlight: params.highlight,
        from: params.from,
        kind: params.kind,
      }) as any,
    );
  }, [params.view, params.filter, params.date, params.highlight, params.from, params.kind, router]);

  return null;
}
