/**
 * Calendar route — redirects to the Workouts hub with the calendar panel active.
 *
 * Deep links and existing navigation to this route will land on the
 * combined Library / Calendar screen with the Calendar view shown.
 */

import { useEffect } from 'react';
import { useRouter, useLocalSearchParams } from 'expo-router';

export default function CalendarRedirect() {
  const router = useRouter();
  const params = useLocalSearchParams();

  useEffect(() => {
    // Forward any deep link params (date, highlight, from, kind) to the index route.
    router.replace({
      pathname: '/(tabs)/training' as any,
      params: { ...params, view: 'calendar' },
    });
  }, []);

  return null;
}
