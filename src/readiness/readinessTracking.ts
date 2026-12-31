/**
 * Deduplicated analytics for workout readiness issues.
 */

import { Platform } from 'react-native';
import { track } from '../analytics/track';
import type { ReadinessIssue, ReadinessSeverity } from './types';

const shown = new Set<string>();
const resolved = new Set<string>();

function key(event: string, issueId: string, extra = ''): string {
  return `${event}:${issueId}:${extra}`;
}

export function resetReadinessTracking(): void {
  shown.clear();
  resolved.clear();
}

export function trackReadinessIssueShown(
  issue: ReadinessIssue,
  props: {
    workoutType?: string | null;
    activityType?: string | null;
    entryPoint?: string | null;
  },
): void {
  const id = key('shown', issue.id, props.entryPoint ?? '');
  if (shown.has(id)) return;
  shown.add(id);
  track('workout_readiness_issue_shown', {
    issue_type: issue.id,
    severity: issue.severity,
    workout_type: props.workoutType ?? null,
    activity_type: props.activityType ?? null,
    platform: Platform.OS,
    entry_point: props.entryPoint ?? null,
  });
}

export function trackReadinessFixTapped(
  issue: ReadinessIssue,
  resolutionMethod: string,
  props: {
    workoutType?: string | null;
    activityType?: string | null;
    entryPoint?: string | null;
  },
): void {
  track('workout_readiness_fix_tapped', {
    issue_type: issue.id,
    severity: issue.severity,
    workout_type: props.workoutType ?? null,
    activity_type: props.activityType ?? null,
    platform: Platform.OS,
    entry_point: props.entryPoint ?? null,
    resolution_method: resolutionMethod,
  });
}

export function trackReadinessIssueResolved(
  issueId: string,
  severity: ReadinessSeverity,
  props: {
    workoutType?: string | null;
    activityType?: string | null;
    entryPoint?: string | null;
  },
): void {
  const id = key('resolved', issueId, props.entryPoint ?? '');
  if (resolved.has(id)) return;
  resolved.add(id);
  track('workout_readiness_issue_resolved', {
    issue_type: issueId,
    severity,
    workout_type: props.workoutType ?? null,
    activity_type: props.activityType ?? null,
    platform: Platform.OS,
    entry_point: props.entryPoint ?? null,
  });
}

export function trackReadinessStartAnyway(
  issueIds: string[],
  props: {
    workoutType?: string | null;
    activityType?: string | null;
    entryPoint?: string | null;
  },
): void {
  track('workout_readiness_start_anyway', {
    issue_type: issueIds.join(','),
    severity: 'warning',
    workout_type: props.workoutType ?? null,
    activity_type: props.activityType ?? null,
    platform: Platform.OS,
    entry_point: props.entryPoint ?? null,
  });
}

export function trackReadinessStartBlocked(
  issue: ReadinessIssue,
  props: {
    workoutType?: string | null;
    activityType?: string | null;
    entryPoint?: string | null;
  },
): void {
  track('workout_readiness_start_blocked', {
    issue_type: issue.id,
    severity: issue.severity,
    workout_type: props.workoutType ?? null,
    activity_type: props.activityType ?? null,
    platform: Platform.OS,
    entry_point: props.entryPoint ?? null,
  });
}
