/**
 * User-facing workout types for the New Run selection screen.
 *
 * These are entry points that choose defaults and configuration.
 * They do not map one-to-one to a distinct workout engine.
 */

import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';
import type { QuickStartType } from './workoutTypes';
import { Colors } from '../constants/theme';

export interface WorkoutTypeOption {
  type: QuickStartType;
  label: string;
  subtitle: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  color: string;
}

export const WORKOUT_TYPE_OPTIONS: WorkoutTypeOption[] = [
  { type: 'free_run', label: 'Free run', subtitle: 'Run without a set finish', icon: 'infinite-outline', color: Colors.accent },
  { type: 'timed', label: 'Timed run', subtitle: 'Run for a set duration', icon: 'time-outline', color: Colors.primary },
  { type: 'distance', label: 'Distance run', subtitle: 'Run a set distance', icon: 'navigate-outline', color: Colors.easy },
  { type: 'easy_run', label: 'Easy run', subtitle: 'Build aerobic endurance', icon: 'leaf-outline', color: Colors.easy },
  { type: 'tempo', label: 'Tempo run', subtitle: 'Sustain a challenging effort', icon: 'flash-outline', color: Colors.warning },
  { type: 'intervals', label: 'Intervals', subtitle: 'Alternate effort and recovery', icon: 'timer-outline', color: Colors.danger },
  { type: 'run_walk', label: 'Run / walk', subtitle: 'Alternate running and walking', icon: 'walk-outline', color: Colors.accent },
  { type: 'custom', label: 'Custom', subtitle: 'Build your own workout', icon: 'options-outline', color: Colors.textSecondary },
];
