import {
  getOverviewStats,
  getEngagementStats,
  getWorkoutCompletionStats,
  getOnboardingFunnel,
  getAIAdoptionRate,
  getTrainingPlanStats,
  getTrainingCalendarStats,
  getTrainingCalendarDaily,
  getDAUOverTime,
  getWorkoutsOverTime,
  getSignupsOverTime,
  getEventsOverTime,
  getTodaysEventsByUser,
  getTrainingPlansByUser,
  getRunLadder,
  getUsersByCountryPlatform,
  getUsersByAppVersion,
  getStravaStats,
  getStravaUsers,
  getHeartRateFeatureStats,
  getHeartRateRetention,
  getShareFunnel,
  getWorkoutCadence,
  getGpsDeniedWorkoutStats,
  getHrScanFunnel,
  getHrNotListedReports,
  getWorkoutPickerStats,
} from '@/lib/queries';
import HeartRateFeatureSection from '@/components/HeartRateFeatureSection';
import SharingSection from '@/components/SharingSection';
import StatCard from '@/components/StatCard';
import DAUChart from '@/components/DAUChart';
import WorkoutsChart from '@/components/WorkoutsChart';
import SignupsChart from '@/components/SignupsChart';
import EventsChart from '@/components/EventsChart';
import OnboardingFunnel from '@/components/OnboardingFunnel';
import CountBars from '@/components/CountBars';
import TodaysActivity from '@/components/TodaysActivity';
import PlatformsSection from '@/components/PlatformsSection';
import CountriesSection from '@/components/CountriesSection';
import AppVersionsSection from '@/components/AppVersionsSection';
import TrainingPlansBreakdown from '@/components/TrainingPlansBreakdown';
import TrainingCalendarSection from '@/components/TrainingCalendarSection';
import StravaUsersBreakdown from '@/components/StravaUsersBreakdown';

/* ── Skeletons ─────────────────────────────────────────────── */

export function CardGridSkeleton({ cols = 4, count = 4 }: { cols?: number; count?: number }) {
  return (
    <div className={`mb-8 grid grid-cols-2 gap-4 lg:grid-cols-${cols}`}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="h-[106px] animate-pulse rounded-xl bg-gray-900" />
      ))}
    </div>
  );
}

export function ChartSkeleton() {
  return <div className="mb-4 h-64 animate-pulse rounded-xl bg-gray-900" />;
}

export function SectionSkeleton() {
  return (
    <div className="mb-8 space-y-3">
      <div className="h-4 w-40 animate-pulse rounded bg-gray-800" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[106px] animate-pulse rounded-xl bg-gray-900" />
        ))}
      </div>
    </div>
  );
}

/* ── Usage ──────────────────────────────────────────────────── */

export async function UsageSection() {
  const [stats, engagement] = await Promise.all([
    getOverviewStats(),
    getEngagementStats(),
  ]);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Usage
      </h2>
      <section className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Accounts" value={stats.totalUsers} detail="Registered users" />
        <StatCard label="DAU" value={stats.dauToday} detail="Unique devices today (UTC)" />
        <StatCard label="WAU" value={stats.wau} detail="Unique devices, rolling 7 days" />
        <StatCard
          label="Pro Subscribers"
          value={stats.proSubscribers}
          detail={`${engagement.freeToPaidRate}% of accounts, active + trialing`}
        />
      </section>
    </>
  );
}

/* ── Training Plans ────────────────────────────────────────── */

export async function TrainingPlansSection() {
  const planStats = await getTrainingPlanStats(30);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        AI Training Plans
      </h2>
      <section className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard
          label="Plans Generated"
          value={planStats.generated}
          detail={`${planStats.uniqueUsers} user${planStats.uniqueUsers !== 1 ? 's' : ''}, last 30 days`}
        />
        <StatCard
          label="Plans Started"
          value={planStats.started}
          detail="Runner completed ≥ 1 plan workout"
        />
        <StatCard
          label="Start Rate"
          value={planStats.startRate}
          format="percent"
          detail="Started ÷ generated, last 30 days"
        />
        <StatCard
          label="Still Active"
          value={planStats.stillActive}
          detail={`${planStats.archived} archived or replaced`}
        />
        <StatCard
          label="Failed Generations"
          value={planStats.failed}
          detail="Errors before a plan was saved"
        />
      </section>
    </>
  );
}

/* ── Training Calendar ─────────────────────────────────────── */

export async function TrainingCalendarSectionAsync() {
  const [calendarStats, calendarDaily] = await Promise.all([
    getTrainingCalendarStats(30),
    getTrainingCalendarDaily(30),
  ]);

  return <TrainingCalendarSection stats={calendarStats} daily={calendarDaily} days={30} />;
}

/* ── Workouts ──────────────────────────────────────────────── */

export async function WorkoutsSection() {
  const [workoutStats, workoutCadence, gpsDeniedStats, pickerStats] = await Promise.all([
    getWorkoutCompletionStats(),
    getWorkoutCadence(),
    getGpsDeniedWorkoutStats(30),
    getWorkoutPickerStats(30),
  ]);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Workouts
      </h2>
      <section className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Started Today" value={workoutStats.startedToday} />
        <StatCard label="Completed Today" value={workoutStats.completedToday} />
        <StatCard label="Started" value={workoutStats.startedPeriod} detail="Last 7 days" />
        <StatCard label="Completed" value={workoutStats.completedPeriod} detail="Last 7 days" />
        <StatCard
          label="Completion Rate"
          value={workoutStats.completionRate}
          format="percent"
          detail="Completed ÷ started, last 7 days"
        />
        <StatCard
          label="Median Days Between"
          value={workoutCadence.medianDays}
          detail={`Across ${workoutCadence.userCount} runner${workoutCadence.userCount !== 1 ? 's' : ''} with ≥ 2 sessions`}
        />
      </section>
      <section className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard
          label="GPS-Denied Rate"
          value={gpsDeniedStats.deniedPct}
          format="percent"
          detail={`${gpsDeniedStats.gpsDeniedWorkouts}/${gpsDeniedStats.totalGpsWorkouts} GPS workouts had location blocked`}
        />
        <StatCard
          label="GPS No-Fix Rate"
          value={gpsDeniedStats.noFixPct}
          format="percent"
          detail={`${gpsDeniedStats.gpsNoFixWorkouts} workouts got 0 samples (not denied)`}
        />
        <StatCard
          label="Picker Dismiss Rate"
          value={pickerStats.dismissRate}
          format="percent"
          detail={`${pickerStats.dismissals}/${pickerStats.opens} opens closed without selecting`}
        />
        <StatCard
          label="Picker Dwell Time"
          value={pickerStats.medianDwellMs > 0 ? `${(pickerStats.medianDwellMs / 1000).toFixed(1)}s` : '—'}
          detail={`Median time before dismissing (${pickerStats.uniqueDismissers} users)`}
        />
      </section>
    </>
  );
}

/* ── Growth & Engagement ───────────────────────────────────── */

export async function GrowthSection() {
  const [engagement, aiAdoption] = await Promise.all([
    getEngagementStats(),
    getAIAdoptionRate(30),
  ]);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Growth &amp; Engagement
      </h2>
      <section className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard
          label="Activation Rate"
          value={engagement.activationRate}
          format="percent"
          detail="Signed up last 30d → completed a workout"
        />
        <StatCard
          label="Core Engagement"
          value={engagement.coreEngagementRate}
          format="percent"
          detail="WAU who started/completed a workout"
        />
        <StatCard
          label="AI Adoption"
          value={aiAdoption.adoptionRate}
          format="percent"
          detail={`${aiAdoption.aiUsersCompleted}/${aiAdoption.aiUsers} AI users completed a workout`}
        />
      </section>
    </>
  );
}

/* ── Sharing ───────────────────────────────────────────────── */

export async function SharingSectionAsync() {
  const shareFunnel = await getShareFunnel(30);
  return <SharingSection data={shareFunnel} days={30} />;
}

/* ── Strava ────────────────────────────────────────────────── */

export async function StravaSectionAsync() {
  const [stravaStats, stravaUsers] = await Promise.all([
    getStravaStats(30),
    getStravaUsers(30),
  ]);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Strava
      </h2>
      <section className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Strava Connected"
          value={stravaStats.connectedUsers}
          detail={`${stravaStats.connectedPct}% of accounts · ${stravaStats.newConnections} new, last 30 days`}
        />
        <StatCard
          label="Strava Pushes"
          value={stravaStats.pushes}
          detail={`${stravaStats.autoPushes} auto-uploaded, last 30 days`}
        />
        <StatCard
          label="Users Pushing"
          value={stravaStats.uniquePushers}
          detail="Pushed ≥ 1 workout, last 30 days"
        />
        <StatCard
          label="Strava Disconnects"
          value={stravaStats.disconnects}
          detail="Last 30 days"
        />
      </section>
      <section className="mb-8">
        <StravaUsersBreakdown data={stravaUsers} />
      </section>
    </>
  );
}

/* ── Heart Rate ────────────────────────────────────────────── */

export async function HeartRateSectionAsync() {
  const [hrStats, hrRetention, hrScanFunnel, hrNotListed] = await Promise.all([
    getHeartRateFeatureStats(30),
    getHeartRateRetention(90),
    getHrScanFunnel(30),
    getHrNotListedReports(30),
  ]);

  return (
    <HeartRateFeatureSection
      stats={hrStats}
      retention={hrRetention}
      scanFunnel={hrScanFunnel}
      notListed={hrNotListed}
      days={30}
      retentionDays={90}
    />
  );
}

/* ── Platforms + Countries ─────────────────────────────────── */

export async function GeographySection() {
  const countries = await getUsersByCountryPlatform(30);

  return (
    <>
      <PlatformsSection data={countries} />
      <CountriesSection data={countries} />
    </>
  );
}

/* ── App Versions ──────────────────────────────────────────── */

export async function AppVersionsSectionAsync() {
  const appVersions = await getUsersByAppVersion(30);
  return <AppVersionsSection data={appVersions} />;
}

/* ── Onboarding Funnel ─────────────────────────────────────── */

export async function OnboardingFunnelSection() {
  const funnel = await getOnboardingFunnel(30);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Onboarding Funnel
      </h2>
      <section className="mb-8">
        <OnboardingFunnel data={funnel} />
      </section>
    </>
  );
}

/* ── Run Ladder ────────────────────────────────────────────── */

export async function RunLadderSection() {
  const runLadder = await getRunLadder(14);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Workout Retention
      </h2>
      <section className="mb-8">
        <CountBars
          title="Run Ladder"
          subtitle={`${runLadder[0]?.eligible ?? 0} runners, first run ≥ 14 days ago`}
          description="How many first-time runners reached each run within 14 days of their first. Runs less than 6 hours apart count as one."
          mode="funnel"
          rows={runLadder.map((s) => ({ label: `Run ${s.step}`, count: s.reached }))}
          emptyText="No runners are 14 days past their first run yet."
        />
      </section>
    </>
  );
}

/* ── Trends (Charts) ───────────────────────────────────────── */

export async function TrendsSection() {
  const [dau, workouts, signups, events] = await Promise.all([
    getDAUOverTime(30),
    getWorkoutsOverTime(30),
    getSignupsOverTime(30),
    getEventsOverTime(30),
  ]);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Trends
      </h2>
      <section className="mb-4">
        <DAUChart data={dau} />
      </section>
      <section className="mb-4">
        <WorkoutsChart data={workouts} />
      </section>
      <section className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SignupsChart data={signups} />
        <EventsChart data={events} />
      </section>
    </>
  );
}

/* ── Drilldowns ────────────────────────────────────────────── */

export async function DrilldownsSection() {
  const [todaysUsers, planUsers] = await Promise.all([
    getTodaysEventsByUser(),
    getTrainingPlansByUser(30),
  ]);

  return (
    <>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Drilldowns
      </h2>
      <section className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <TodaysActivity data={todaysUsers} />
        <TrainingPlansBreakdown data={planUsers} />
      </section>
    </>
  );
}
