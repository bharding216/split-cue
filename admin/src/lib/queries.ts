import { createServiceClient } from './supabase-server';

export type OverviewStats = {
  totalUsers: number;
  dauToday: number;
  wau: number;
  proSubscribers: number;
};

export type EngagementStats = {
  activationRate: number;
  coreEngagementRate: number;
  freeToPaidRate: number;
};

export type WorkoutCompletionStats = {
  startedToday: number;
  completedToday: number;
  startedPeriod: number;
  completedPeriod: number;
  completionRate: number;
  unmatchedPeriod: number;
};

export type FunnelStep = {
  step: string;
  user_count: number;
  pct: number;
};

export type AIAdoptionStats = {
  aiUsers: number;
  aiUsersCompleted: number;
  adoptionRate: number;
};

export type TrainingPlanStats = {
  generated: number;
  stillActive: number;
  archived: number;
  started: number;
  failed: number;
  uniqueUsers: number;
  startRate: number;
};

export type TrainingCalendarStats = {
  viewers: number;
  viewersWithAction: number;
  workoutsAdded: number;
  workoutsAddedPicker: number;
  workoutsAddedVoice: number;
  workoutsStarted: number;
  workoutsEdited: number;
  workoutsRemoved: number;
  workoutsMoved: number;
  runsViewed: number;
  runsRepeated: number;
  uniqueAdders: number;
  uniqueStarters: number;
  activeUsers: number;
};

export type TrainingCalendarDaily = {
  date: string;
  viewers: number;
  added: number;
  started: number;
};

export type DailyCount = {
  date: string;
  count: number;
};

export type DailyWorkoutCount = {
  date: string;
  started: number;
  completed: number;
};

export type UserEventBreakdown = {
  anonymous_user_id: string;
  display_name: string;
  event_count: number;
  events: string[];
};

export type RunLadderStep = {
  step: number;
  eligible: number;
  reached: number;
};

export type CountryCount = {
  country: string;
  user_count: number;
};

export type CountryPlatformCount = {
  country: string;
  platform: 'ios' | 'android' | 'unknown';
  user_count: number;
};

export type AppVersionCount = {
  app_version: string;
  user_count: number;
};

export type TrainingPlanUserBreakdown = {
  user_id: string;
  display_name: string;
  plan_count: number;
  accepted_count: number;
  latest_at: string;
};

export type StravaStats = {
  connectedUsers: number;
  connectedPct: number;
  newConnections: number;
  disconnects: number;
  pushes: number;
  autoPushes: number;
  uniquePushers: number;
};

export type HeartRateFeatureStats = {
  activeDevices: number;
  hrDevices: number;
  adoptionPct: number;
  hrWorkoutsStarted: number;
  hrWorkoutsCompleted: number;
  completionPct: number;
  hrCompleters: number;
  analysisViewers: number;
  analysisPct: number;
  upgradeClickers: number;
  upgradeConverted: number;
  conversionPct: number;
  consentGranted: number;
  consentDeclined: number;
  connectionFailures: number;
};

export type HeartRateRetentionRow = {
  cohort: string;
  runners: number;
  second_run_pct: number;
  runs_per_active_week: number | null;
  pro_pct: number;
};

export type StravaUser = {
  user_id: string;
  display_name: string;
  athlete_name: string | null;
  is_connected: boolean;
  connected_at: string | null;
  push_count: number;
  pushes_period: number;
  auto_push_count: number;
  latest_push_at: string | null;
};

export type SecondRunCohort = {
  cohort: string;
  first_runners: number;
  eligible_7: number;
  returned_7: number;
  eligible_14: number;
  returned_14: number;
  eligible_30: number;
  returned_30: number;
};

export type FirstRunBreakdownRow = {
  dimension: string;
  value: string;
  first_runners: number;
  eligible: number;
  returned: number;
  return_pct: number | null;
};

export type FirstRunUser = {
  anonymous_user_id: string;
  display_name: string | null;
  first_at: string;
  first_workout: string | null;
  first_source: string | null;
  first_category: string | null;
  first_minutes: number;
  first_ended: string;
  second_at: string | null;
  second_workout: string | null;
  gap_days: number | null;
  total_runs: number;
  platform: string | null;
  country: string | null;
};

export type TimelineEvent = {
  created_at: string;
  event_name: string;
  metadata: Record<string, unknown> | null;
  app_version: string | null;
  environment: string | null;
  user_id: string | null;
};

export type FunnelCount = {
  step: string;
  user_count: number;
};

export type SurveyReason = {
  reason: string;
  user_count: number;
};

export type SurveyComment = {
  created_at: string;
  anonymous_user_id: string;
  reason: string | null;
  detail: string;
  platform: string | null;
  app_version: string | null;
  runs_since: number;
};

/**
 * Fetch all overview metrics in parallel.
 */
export async function getOverviewStats(): Promise<OverviewStats> {
  const supabase = createServiceClient();

  const [
    totalUsersRes,
    dauRes,
    wauRes,
    proSubsRes,
  ] = await Promise.all([
    supabase.rpc('total_users'),
    supabase.rpc('dau_today'),
    supabase.rpc('wau'),
    supabase.rpc('pro_subscribers'),
  ]);

  return {
    totalUsers: (totalUsersRes.data as number) ?? 0,
    dauToday: (dauRes.data as number) ?? 0,
    wau: (wauRes.data as number) ?? 0,
    proSubscribers: (proSubsRes.data as number) ?? 0,
  };
}

/**
 * Fetch engagement / conversion metrics.
 */
export async function getEngagementStats(): Promise<EngagementStats> {
  const supabase = createServiceClient();

  const [activationRes, engagementRes, conversionRes] =
    await Promise.all([
      supabase.rpc('activation_rate'),
      supabase.rpc('core_engagement_rate'),
      supabase.rpc('free_to_paid_rate'),
    ]);

  return {
    activationRate: (activationRes.data as number) ?? 0,
    coreEngagementRate: (engagementRes.data as number) ?? 0,
    freeToPaidRate: (conversionRes.data as number) ?? 0,
  };
}

/**
 * Workout started/completed stats (today + last 7 days).
 * Counts paired sessions from workout_lifecycle_matches.
 */
export async function getWorkoutCompletionStats(): Promise<WorkoutCompletionStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('workout_completion_stats', { num_days: 7 });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    startedToday: row?.started_today ?? 0,
    completedToday: row?.completed_today ?? 0,
    startedPeriod: row?.started_period ?? 0,
    completedPeriod: row?.completed_period ?? 0,
    completionRate: row?.completion_rate ?? 0,
    unmatchedPeriod: row?.unmatched_period ?? 0,
  };
}

/**
 * Onboarding funnel (last N days).
 */
export async function getOnboardingFunnel(days = 30): Promise<FunnelStep[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('onboarding_funnel', { num_days: days });
  return (data as FunnelStep[]) ?? [];
}

/**
 * AI workout plan adoption rate (last N days).
 */
export async function getAIAdoptionRate(days = 30): Promise<AIAdoptionStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('ai_adoption_rate', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    aiUsers: row?.ai_users ?? 0,
    aiUsersCompleted: row?.ai_users_completed ?? 0,
    adoptionRate: row?.adoption_rate ?? 0,
  };
}

/**
 * AI training plans generated vs started (last N days).
 */
export async function getTrainingPlanStats(days = 30): Promise<TrainingPlanStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('training_plan_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    generated: row?.generated ?? 0,
    stillActive: row?.still_active ?? 0,
    archived: row?.archived ?? 0,
    started: row?.accepted ?? 0,
    failed: row?.failed ?? 0,
    uniqueUsers: row?.unique_users ?? 0,
    startRate: row?.acceptance_rate ?? 0,
  };
}

/**
 * Workouts started and completed per day (last N days), paired by session.
 */
export async function getWorkoutsOverTime(days = 30): Promise<DailyWorkoutCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('workouts_per_day', { num_days: days });
  return (data as DailyWorkoutCount[]) ?? [];
}

/**
 * DAU per day for the last N days.
 */
export async function getDAUOverTime(days = 30): Promise<DailyCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('dau_per_day', { num_days: days });
  return (data as DailyCount[]) ?? [];
}

/**
 * Signups per day for the last N days.
 */
export async function getSignupsOverTime(days = 30): Promise<DailyCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('signups_per_day', { num_days: days });
  return (data as DailyCount[]) ?? [];
}

/**
 * Event count per day for the last N days.
 */
export async function getEventsOverTime(days = 30): Promise<DailyCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('events_per_day', { num_days: days });
  return (data as DailyCount[]) ?? [];
}

/**
 * Unique devices by country and platform for the last N days.
 * Devices whose latest open came from a build without country or platform
 * tracking report that field as "unknown".
 */
export async function getUsersByCountryPlatform(days = 30): Promise<CountryPlatformCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('users_by_country_platform', { num_days: days });
  return (data as CountryPlatformCount[]) ?? [];
}

/**
 * Unique devices by app version for the last N days, newest version first.
 * Each device is counted once, using the version from its latest app open.
 */
export async function getUsersByAppVersion(days = 30): Promise<AppVersionCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('users_by_app_version', { num_days: days });
  const rows = (data as AppVersionCount[]) ?? [];
  return rows.sort((a, b) => {
    if (a.app_version === 'unknown') return 1;
    if (b.app_version === 'unknown') return -1;
    return b.app_version.localeCompare(a.app_version, undefined, { numeric: true });
  });
}

/**
 * Today's events broken down by anonymous user.
 */
export async function getTodaysEventsByUser(): Promise<UserEventBreakdown[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('todays_events_by_user');
  return (data as UserEventBreakdown[]) ?? [];
}

/**
 * AI training plans broken down by user (last N days).
 */
export async function getTrainingPlansByUser(days = 30): Promise<TrainingPlanUserBreakdown[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('training_plans_by_user', { num_days: days });
  return (data as TrainingPlanUserBreakdown[]) ?? [];
}

/**
 * Training Calendar engagement summary (last N days).
 */
export async function getTrainingCalendarStats(days = 30): Promise<TrainingCalendarStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('training_calendar_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    viewers: row?.viewers ?? 0,
    viewersWithAction: row?.viewers_with_action ?? 0,
    workoutsAdded: row?.workouts_added ?? 0,
    workoutsAddedPicker: row?.workouts_added_picker ?? 0,
    workoutsAddedVoice: row?.workouts_added_voice ?? 0,
    workoutsStarted: row?.workouts_started ?? 0,
    workoutsEdited: row?.workouts_edited ?? 0,
    workoutsRemoved: row?.workouts_removed ?? 0,
    workoutsMoved: row?.workouts_moved ?? 0,
    runsViewed: row?.runs_viewed ?? 0,
    runsRepeated: row?.runs_repeated ?? 0,
    uniqueAdders: row?.unique_adders ?? 0,
    uniqueStarters: row?.unique_starters ?? 0,
    activeUsers: row?.active_users ?? 0,
  };
}

/**
 * Training Calendar daily time-series (last N days).
 */
export async function getTrainingCalendarDaily(days = 30): Promise<TrainingCalendarDaily[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('training_calendar_per_day', { num_days: days });
  return (data as TrainingCalendarDaily[]) ?? [];
}

/**
 * Run ladder: of runners whose first run was at least N days ago, how many
 * reached run 2, 3, 4, 5 within N days (runs under 6 hours apart merge).
 */
export async function getRunLadder(windowDays = 14): Promise<RunLadderStep[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('run_ladder', { window_days: windowDays });
  return (data as RunLadderStep[]) ?? [];
}

export interface ShareFunnelRow {
  share_type: string;
  shares: number;
  sharers: number;
  with_image: number;
  opens: number;
  app_opens: number;
  store_clicks: number;
  imports: number;
  deferred_installs: number;
  completions: number;
  activated_runners: number;
  reshares: number;
  activated_per_sharer: number | null;
}

/**
 * Share funnel for links created in the last N days, by share type plus an
 * 'all' row: opens, store taps, imports, installs, completions, re-shares.
 */
export async function getShareFunnel(days = 30): Promise<ShareFunnelRow[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('share_funnel', { num_days: days });
  return (data as ShareFunnelRow[]) ?? [];
}

/**
 * Strava connections (current) and push activity (last N days).
 */
export async function getStravaStats(days = 30): Promise<StravaStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('strava_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    connectedUsers: row?.connected_users ?? 0,
    connectedPct: row?.connected_pct ?? 0,
    newConnections: row?.new_connections ?? 0,
    disconnects: row?.disconnects ?? 0,
    pushes: row?.pushes ?? 0,
    autoPushes: row?.auto_pushes ?? 0,
    uniquePushers: row?.unique_pushers ?? 0,
  };
}

/**
 * Second-run retention by weekly cohort of first runs (qualifying runs only).
 */
export async function getSecondRunRetention(weeks = 12): Promise<SecondRunCohort[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('second_run_retention', { cohort_weeks: weeks });
  return (data as SecondRunCohort[]) ?? [];
}

/**
 * First runs grouped by how they started, with 14-day return rates.
 */
export async function getFirstRunBreakdown(days = 90): Promise<FirstRunBreakdownRow[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('first_run_breakdown', { num_days: days });
  return (data as FirstRunBreakdownRow[]) ?? [];
}

/**
 * Runners whose first qualifying run was in the last N days, newest first.
 */
export async function getFirstRunUsers(days = 30): Promise<FirstRunUser[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('first_run_users', { num_days: days });
  return (data as FirstRunUser[]) ?? [];
}

/**
 * Every event for one device, newest first.
 */
export async function getUserTimeline(anonymousUserId: string, maxRows = 500): Promise<TimelineEvent[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('user_timeline', {
    p_anonymous_user_id: anonymousUserId,
    max_rows: maxRows,
  });
  return (data as TimelineEvent[]) ?? [];
}

/**
 * Next-run suggestion → calendar → reminder → run, unique devices (last N days).
 */
export async function getNextRunFunnel(days = 30): Promise<FunnelCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('next_run_funnel', { num_days: days });
  return (data as FunnelCount[]) ?? [];
}

/**
 * Suggestion return rate: saw suggestion → returned on date → ran suggested workout.
 * Measures whether runners come back around the suggested date (±1 day) even
 * if they choose a different workout, vs. actually running the suggestion.
 */
export async function getSuggestionReturnRate(days = 30): Promise<FunnelCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('suggestion_return_rate', { num_days: days });
  return (data as FunnelCount[]) ?? [];
}

export type FalseStartPatterns = {
  totalRestarts: number;
  uniqueRestarters: number;
  sameWorkoutPct: number;
  medianSecondsToRestart: number;
  topWorkoutChanges: Record<string, number>;
  restartByRunNumber: Record<string, number>;
};

/**
 * Aggregate false-start restart patterns (last N days).
 */
export async function getFalseStartPatterns(days = 30): Promise<FalseStartPatterns> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('false_start_patterns', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    totalRestarts: row?.total_restarts ?? 0,
    uniqueRestarters: row?.unique_restarters ?? 0,
    sameWorkoutPct: Number(row?.same_workout_pct ?? 0),
    medianSecondsToRestart: Number(row?.median_seconds_to_restart ?? 0),
    topWorkoutChanges: (row?.top_workout_changes as Record<string, number>) ?? {},
    restartByRunNumber: (row?.restart_by_run_number as Record<string, number>) ?? {},
  };
}

/**
 * Lapsed-runner survey answers (last N days).
 */
export async function getLapsedSurveyBreakdown(days = 90): Promise<SurveyReason[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('lapsed_survey_breakdown', { num_days: days });
  return (data as SurveyReason[]) ?? [];
}

/**
 * Lapsed-runner survey response rates: saw it, answered, commented, closed (last N days).
 */
export async function getLapsedSurveySummary(days = 90): Promise<FunnelCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('lapsed_survey_summary', { num_days: days });
  return (data as FunnelCount[]) ?? [];
}

/**
 * Free-text comments from the lapsed-runner survey, newest first (last N days).
 */
export async function getLapsedSurveyComments(days = 90, maxRows = 100): Promise<SurveyComment[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('lapsed_survey_comments', { num_days: days, max_rows: maxRows });
  return (data as SurveyComment[]) ?? [];
}

/**
 * Run reminders: asked → blocked → scheduled → opened → started → finished (last N days).
 */
export async function getRunReminderFunnel(days = 30): Promise<FunnelCount[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('run_reminder_funnel', { num_days: days });
  return (data as FunnelCount[]) ?? [];
}

/**
 * Heart rate feature adoption, completion, analysis views, upgrades, consent
 * and connection failures (last N days). Built from usage events only.
 */
export async function getHeartRateFeatureStats(days = 30): Promise<HeartRateFeatureStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('hr_feature_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    activeDevices: row?.active_devices ?? 0,
    hrDevices: row?.hr_devices ?? 0,
    adoptionPct: Number(row?.adoption_pct ?? 0),
    hrWorkoutsStarted: row?.hr_workouts_started ?? 0,
    hrWorkoutsCompleted: row?.hr_workouts_completed ?? 0,
    completionPct: Number(row?.completion_pct ?? 0),
    hrCompleters: row?.hr_completers ?? 0,
    analysisViewers: row?.analysis_viewers ?? 0,
    analysisPct: Number(row?.analysis_pct ?? 0),
    upgradeClickers: row?.upgrade_clickers ?? 0,
    upgradeConverted: row?.upgrade_converted ?? 0,
    conversionPct: Number(row?.conversion_pct ?? 0),
    consentGranted: row?.consent_granted ?? 0,
    consentDeclined: row?.consent_declined ?? 0,
    connectionFailures: row?.connection_failures ?? 0,
  };
}

/**
 * Runners who recorded heart rate vs. those who didn't, for runners whose
 * first qualifying run was in the last N days.
 */
export async function getHeartRateRetention(days = 90): Promise<HeartRateRetentionRow[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('hr_retention_comparison', { num_days: days });
  return (data as HeartRateRetentionRow[]) ?? [];
}

/**
 * Users connected to Strava or who have pushed a workout, most pushes first.
 */
export async function getStravaUsers(days = 30): Promise<StravaUser[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('strava_users', { num_days: days });
  return (data as StravaUser[]) ?? [];
}

// ── Update Prompt Analytics ──────────────────────────────────

export type WorkoutCadenceStats = {
  medianDays: number;
  userCount: number;
};

/**
 * Median days between workouts across all users with ≥ 2 sessions.
 * Sessions merge qualifying runs < 6 hours apart.
 */
export async function getWorkoutCadence(): Promise<WorkoutCadenceStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('median_days_between_workouts');
  const row = Array.isArray(data) ? data[0] : data;
  return {
    medianDays: Number(row?.median_days ?? 0),
    userCount: row?.user_count ?? 0,
  };
}

export type UpdatePromptsByVersion = {
  runtime_version: string;
  required_count: number;
  suggested_count: number;
};

export type UpdateFunnelStep = {
  step: string;
  user_count: number;
};

/**
 * Funnel of update prompt events: required shown/tapped, suggested shown/tapped/dismissed.
 */
export async function getUpdateFunnel(days = 30): Promise<UpdateFunnelStep[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('update_funnel', { num_days: days });
  return (data as UpdateFunnelStep[]) ?? [];
}

/**
 * Which runtime versions triggered update prompts and how many users per version.
 */
export async function getUpdatePromptsByVersion(days = 30): Promise<UpdatePromptsByVersion[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('update_prompts_by_version', { num_days: days });
  return (data as UpdatePromptsByVersion[]) ?? [];
}

// ── UX-Timeline Dashboard Cards ──────────────────────────────

export type GpsDeniedWorkoutStats = {
  totalGpsWorkouts: number;
  gpsDeniedWorkouts: number;
  deniedPct: number;
  gpsNoFixWorkouts: number;
  noFixPct: number;
};

/**
 * Workouts started with GPS enabled but location blocked (zero samples).
 */
export async function getGpsDeniedWorkoutStats(days = 30): Promise<GpsDeniedWorkoutStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('gps_denied_workout_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    totalGpsWorkouts: row?.total_gps_workouts ?? 0,
    gpsDeniedWorkouts: row?.gps_denied_workouts ?? 0,
    deniedPct: Number(row?.denied_pct ?? 0),
    gpsNoFixWorkouts: row?.gps_no_fix_workouts ?? 0,
    noFixPct: Number(row?.no_fix_pct ?? 0),
  };
}

export type HrScanFunnelRow = {
  guide_kind: string;
  scans_found: number;
  scans_empty: number;
  total_scans: number;
  success_pct: number;
};

/**
 * HR scan outcomes (found vs. empty) grouped by device guide kind.
 */
export async function getHrScanFunnel(days = 30): Promise<HrScanFunnelRow[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('hr_scan_funnel', { num_days: days });
  return (data as HrScanFunnelRow[]) ?? [];
}

export type HrNotListedReport = {
  name: string;
  type: string;
};

export type HrNotListedStats = {
  totalReports: number;
  uniqueReporters: number;
  deviceNames: HrNotListedReport[];
};

/**
 * HR "device not listed" reports with device names.
 */
export async function getHrNotListedReports(days = 30): Promise<HrNotListedStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('hr_not_listed_reports', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    totalReports: row?.total_reports ?? 0,
    uniqueReporters: row?.unique_reporters ?? 0,
    deviceNames: (row?.device_names as HrNotListedReport[]) ?? [],
  };
}

export type WorkoutPickerStats = {
  opens: number;
  dismissals: number;
  dismissRate: number;
  medianDwellMs: number;
  uniqueOpeners: number;
  uniqueDismissers: number;
};

/**
 * Workout picker open / dismiss engagement stats.
 */
export async function getWorkoutPickerStats(days = 30): Promise<WorkoutPickerStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('workout_picker_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    opens: row?.opens ?? 0,
    dismissals: row?.dismissals ?? 0,
    dismissRate: Number(row?.dismiss_rate ?? 0),
    medianDwellMs: Number(row?.median_dwell_ms ?? 0),
    uniqueOpeners: row?.unique_openers ?? 0,
    uniqueDismissers: row?.unique_dismissers ?? 0,
  };
}

// ── Fitness Benchmark Metrics ─────────────────────────────────

export type ActivationRate48hStats = {
  installs: number;
  activated: number;
  activationPct: number;
};

/**
 * % of new installs who complete a qualifying run within 48 hours.
 * Only counts installs at least 48 hours old.
 */
export async function getActivationRate48h(days = 30): Promise<ActivationRate48hStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('activation_rate_48h', { num_days: days });
  if (error) console.error('activation_rate_48h failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    installs: row?.installs ?? 0,
    activated: row?.activated ?? 0,
    activationPct: Number(row?.activation_pct ?? 0),
  };
}

export type CohortRetentionStats = {
  week1CohortSize: number;
  week1Active: number;
  week1Pct: number;
  week4CohortSize: number;
  week4Active: number;
  week4Pct: number;
};

/**
 * Week-1 and Week-4 cohort retention: % of an install cohort who
 * started a workout in the given week after install.
 */
export async function getCohortRetention(): Promise<CohortRetentionStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('cohort_retention_weekly');
  if (error) console.error('cohort_retention_weekly failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    week1CohortSize: row?.week1_cohort_size ?? 0,
    week1Active: row?.week1_active ?? 0,
    week1Pct: Number(row?.week1_pct ?? 0),
    week4CohortSize: row?.week4_cohort_size ?? 0,
    week4Active: row?.week4_active ?? 0,
    week4Pct: Number(row?.week4_pct ?? 0),
  };
}

export type QualifiedCompletionStats = {
  qualifiedEnded: number;
  qualifiedCompletions: number;
  completionPct: number;
};

/**
 * Workout completion rate excluding runs under 2 minutes.
 */
export async function getQualifiedCompletionRate(days = 7): Promise<QualifiedCompletionStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('workout_completion_rate_qualified', { num_days: days });
  if (error) console.error('workout_completion_rate_qualified failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    qualifiedEnded: row?.qualified_ended ?? 0,
    qualifiedCompletions: row?.qualified_completions ?? 0,
    completionPct: Number(row?.completion_pct ?? 0),
  };
}

export type WarStickinessStats = {
  activeRunners: number;
  multiRunRunners: number;
  stickinessPct: number;
  consecutive3wkRunners: number;
};

/**
 * WAR stickiness: % of active runners logging 2+ runs/week,
 * plus runners sustaining that for 3+ consecutive weeks.
 */
export async function getWarStickiness(weeks = 8): Promise<WarStickinessStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('war_stickiness', { num_weeks: weeks });
  if (error) console.error('war_stickiness failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    activeRunners: row?.active_runners ?? 0,
    multiRunRunners: row?.multi_run_runners ?? 0,
    stickinessPct: Number(row?.stickiness_pct ?? 0),
    consecutive3wkRunners: row?.consecutive_3wk_runners ?? 0,
  };
}

// ── New vs Returning Splits ──────────────────────────────────

export type DAUTodaySplit = {
  newDevices: number;
  returningDevices: number;
};

export type DailyDAUSplit = {
  date: string;
  new_devices: number;
  returning_devices: number;
};

export type DailyWorkoutSplit = {
  date: string;
  new_started: number;
  returning_started: number;
  new_completed: number;
  returning_completed: number;
};

export type WorkoutNewReturningStats = {
  newStartedToday: number;
  returningStartedToday: number;
  newCompletedToday: number;
  returningCompletedToday: number;
  newStartedPeriod: number;
  returningStartedPeriod: number;
  newCompletedPeriod: number;
  returningCompletedPeriod: number;
};

/**
 * Today's DAU split into new (first open today) vs returning.
 */
export async function getDAUTodaySplit(): Promise<DAUTodaySplit> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('dau_today_split');
  const row = Array.isArray(data) ? data[0] : data;
  return {
    newDevices: row?.new_devices ?? 0,
    returningDevices: row?.returning_devices ?? 0,
  };
}

/**
 * DAU per day split into new vs returning for the last N days.
 */
export async function getDAUOverTimeSplit(days = 30): Promise<DailyDAUSplit[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('dau_per_day_split', { num_days: days });
  return (data as DailyDAUSplit[]) ?? [];
}

/**
 * Workouts started/completed per day split into new vs returning (last N days).
 */
export async function getWorkoutsOverTimeSplit(days = 30): Promise<DailyWorkoutSplit[]> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('workouts_per_day_split', { num_days: days });
  return (data as DailyWorkoutSplit[]) ?? [];
}

/**
 * Workout new/returning stats for stat cards (today + last N days).
 */
export async function getWorkoutNewReturningStats(days = 7): Promise<WorkoutNewReturningStats> {
  const supabase = createServiceClient();

  const { data } = await supabase.rpc('workout_new_returning_stats', { num_days: days });
  const row = Array.isArray(data) ? data[0] : data;
  return {
    newStartedToday: row?.new_started_today ?? 0,
    returningStartedToday: row?.returning_started_today ?? 0,
    newCompletedToday: row?.new_completed_today ?? 0,
    returningCompletedToday: row?.returning_completed_today ?? 0,
    newStartedPeriod: row?.new_started_period ?? 0,
    returningStartedPeriod: row?.returning_started_period ?? 0,
    newCompletedPeriod: row?.new_completed_period ?? 0,
    returningCompletedPeriod: row?.returning_completed_period ?? 0,
  };
}

// ── Pre-Workout UX Metrics ───────────────────────────────────

export type TimeToStartStats = {
  medianMs: number;
  p75Ms: number;
  p90Ms: number;
  sampleCount: number;
};

/**
 * Time from app open to workout start (median + percentiles).
 * Only counts sessions with time_to_start_ms on the workout_started event.
 */
export async function getTimeToStartStats(days = 30): Promise<TimeToStartStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('time_to_start_stats', { num_days: days });
  if (error) console.error('time_to_start_stats failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    medianMs: Number(row?.median_ms ?? 0),
    p75Ms: Number(row?.p75_ms ?? 0),
    p90Ms: Number(row?.p90_ms ?? 0),
    sampleCount: row?.sample_count ?? 0,
  };
}

export type ScreensBeforeStartStats = {
  medianScreens: number;
  p75Screens: number;
  p90Screens: number;
  sampleCount: number;
};

/**
 * Screens visited before starting a workout.
 */
export async function getScreensBeforeStartStats(days = 30): Promise<ScreensBeforeStartStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('screens_before_start_stats', { num_days: days });
  if (error) console.error('screens_before_start_stats failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    medianScreens: Number(row?.median_screens ?? 0),
    p75Screens: Number(row?.p75_screens ?? 0),
    p90Screens: Number(row?.p90_screens ?? 0),
    sampleCount: row?.sample_count ?? 0,
  };
}

export type ConfigAbandonmentStats = {
  configEntries: number;
  configStarts: number;
  configAbandons: number;
  abandonmentRate: number;
  medianTimeInConfigMs: number;
};

/**
 * Configuration abandonment rate and median time spent before leaving.
 */
export async function getConfigAbandonmentStats(days = 30): Promise<ConfigAbandonmentStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('config_abandonment_stats', { num_days: days });
  if (error) console.error('config_abandonment_stats failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    configEntries: row?.config_entries ?? 0,
    configStarts: row?.config_starts ?? 0,
    configAbandons: row?.config_abandons ?? 0,
    abandonmentRate: Number(row?.abandonment_rate ?? 0),
    medianTimeInConfigMs: Number(row?.median_time_in_config_ms ?? 0),
  };
}

export type NewUserFirstCompletionStats = {
  newUsers: number;
  startedFirst: number;
  completedFirst: number;
  startRate: number;
  completionRate: number;
};

/**
 * New-user first workout completion rate.
 */
export async function getNewUserFirstCompletion(days = 30): Promise<NewUserFirstCompletionStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('new_user_first_completion', { num_days: days });
  if (error) console.error('new_user_first_completion failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    newUsers: row?.new_users ?? 0,
    startedFirst: row?.started_first ?? 0,
    completedFirst: row?.completed_first ?? 0,
    startRate: Number(row?.start_rate ?? 0),
    completionRate: Number(row?.completion_rate ?? 0),
  };
}

export type ScreenErrorStats = {
  totalErrors: number;
  uniqueDevices: number;
  errorsPerDau: number;
  edgeRetries: number;
  orphanedSessions: number;
};

/**
 * Error and reliability proxy metrics.
 */
export async function getScreenErrorStats(days = 30): Promise<ScreenErrorStats> {
  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc('screen_error_stats', { num_days: days });
  if (error) console.error('screen_error_stats failed:', error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    totalErrors: row?.total_errors ?? 0,
    uniqueDevices: row?.unique_devices ?? 0,
    errorsPerDau: Number(row?.errors_per_dau ?? 0),
    edgeRetries: row?.edge_retries ?? 0,
    orphanedSessions: row?.orphaned_sessions ?? 0,
  };
}
