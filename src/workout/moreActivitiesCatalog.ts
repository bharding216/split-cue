/**
 * Additional activity entry points shown beneath the running workout types.
 * Running remains the primary New Workout experience.
 */

import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';
import type { QuickStartType } from './workoutTypes';
import { Colors } from '../constants/theme';

export interface MoreActivityOption {
  type: QuickStartType;
  label: string;
  subtitle: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  color: string;
}

export function isMoreActivityType(type: QuickStartType): boolean {
  return MORE_ACTIVITY_OPTIONS.some((option) => option.type === type);
}

export function templateAnalyticsProps(type: QuickStartType): {
  template_category: 'running' | 'more_activities';
  template_type: QuickStartType;
} {
  return {
    template_category: isMoreActivityType(type) ? 'more_activities' : 'running',
    template_type: type,
  };
}

export const MORE_ACTIVITY_OPTIONS: MoreActivityOption[] = [
  {
    type: 'indoor_bike',
    label: 'Indoor bike',
    subtitle: 'Ride by time, intervals, or heart rate.',
    icon: 'bicycle-outline',
    color: Colors.primary,
  },
  {
    type: 'strength',
    label: 'Strength training',
    subtitle: 'Track time and heart rate while you lift.',
    icon: 'barbell-outline',
    color: Colors.accent,
  },
  {
    type: 'circuit',
    label: 'Circuit training',
    subtitle: 'Build guided exercises with work and rest intervals.',
    icon: 'repeat-outline',
    color: Colors.warning,
  },
  {
    type: 'brick',
    label: 'Bike + run brick',
    subtitle: 'Combine an indoor ride and a run in one workout.',
    icon: 'swap-horizontal-outline',
    color: Colors.easy,
  },
];
