/**
 * Shared workout launch paths.
 *
 * Every entry point that used to jump straight into the active workout
 * now opens the pre-workout readiness screen first. Resume after a close
 * still goes directly to the run screen.
 */

export function readyWorkoutHref(workoutId: string): string {
  return `/workout/ready/${workoutId}`;
}

export function activeWorkoutHref(workoutId: string): string {
  return `/workout/run/${workoutId}?autoStart=1`;
}

export function resumeWorkoutHref(workoutId: string): string {
  return `/workout/run/${workoutId}?resume=1`;
}

export function configureWorkoutHref(workoutId: string): {
  pathname: '/workout/configure';
  params: { id: string };
} {
  return { pathname: '/workout/configure', params: { id: workoutId } };
}
