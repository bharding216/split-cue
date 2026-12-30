/**
 * Schedule a saved workout onto the training calendar as a one-time
 * entry or a recurrence rule. Does not create or duplicate library workouts.
 */

import { addWorkoutToCalendar } from '../ai/planService';
import { createWorkoutRecurrence } from '../ai/recurrenceService';
import type { PlanWorkout } from '../types/database';
import { track } from '../analytics/track';
import type { WorkoutDefinition } from './workoutTypes';
import {
  firstOccurrenceDate,
  occurrenceId,
  recurrenceAnalyticsProps,
  type RecurrenceRule,
} from './workoutRecurrence';
import { categorizeWorkout } from './workoutTypes';

export async function scheduleCalendarWorkout(input: {
  planId: string;
  userId: string;
  planStartDate: string;
  date: string;
  workout: WorkoutDefinition;
  rule?: RecurrenceRule | null;
  screen?: string;
}): Promise<{ id: string; date: string }> {
  if (input.rule) {
    const rule = { ...input.rule, startDate: input.date };
    const created = await createWorkoutRecurrence({
      userId: input.userId,
      planId: input.planId,
      workout: input.workout,
      rule,
    });
    const firstDate = firstOccurrenceDate(rule) ?? input.date;
    track('recurring_workout_created', {
      ...recurrenceAnalyticsProps(rule),
      workout_type: categorizeWorkout(input.workout),
    });
    track('workout_scheduled', {
      workout_id: input.workout.id,
      workout_name: input.workout.name,
      date: firstDate,
      screen: input.screen,
      recurring: true,
    });
    return { id: occurrenceId(created.id, firstDate), date: firstDate };
  }

  const added: PlanWorkout = await addWorkoutToCalendar(
    input.planId,
    input.userId,
    input.date,
    input.workout,
    input.planStartDate,
  );
  track('workout_scheduled', {
    workout_id: input.workout.id,
    workout_name: input.workout.name,
    date: input.date,
    screen: input.screen,
    recurring: false,
  });
  return { id: added.id, date: added.date };
}
