import { Suspense } from 'react';
import { createAuthServerClient } from '@/lib/supabase-server-actions';
import SignOutButton from '@/components/SignOutButton';
import NavLink from '@/components/NavLink';

import {
  UsageSection,
  TrainingPlansSection,
  TrainingCalendarSectionAsync,
  WorkoutsSection,
  GrowthSection,
  SharingSectionAsync,
  StravaSectionAsync,
  HeartRateSectionAsync,
  GeographySection,
  AppVersionsSectionAsync,
  OnboardingFunnelSection,
  RunLadderSection,
  FitnessBenchmarksSection,
  PreWorkoutUXSection,
  TrendsSection,
  DrilldownsSection,
  CardGridSkeleton,
  ChartSkeleton,
  SectionSkeleton,
} from './sections';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const supabase = await createAuthServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">SplitCue Admin</h1>
          <p className="mt-1 break-all text-sm text-gray-400">
            Signed in as {user?.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <NavLink
            href="/retention"
            className="rounded-lg border border-gray-700 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
          >
            Retention
          </NavLink>
          <NavLink
            href="/notifications"
            className="rounded-lg border border-gray-700 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
          >
            Notifications
          </NavLink>
          <NavLink
            href="/versions"
            className="rounded-lg border border-gray-700 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
          >
            Versions
          </NavLink>
          <SignOutButton />
        </div>
      </header>

      {/* ── Usage ─────────────────────────────────────────── */}
      <Suspense fallback={<CardGridSkeleton cols={4} count={4} />}>
        <UsageSection />
      </Suspense>

      {/* ── Training Plans ────────────────────────────────── */}
      <Suspense fallback={<CardGridSkeleton cols={5} count={5} />}>
        <TrainingPlansSection />
      </Suspense>

      {/* ── Training Calendar ─────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <TrainingCalendarSectionAsync />
      </Suspense>

      {/* ── Workouts ──────────────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <WorkoutsSection />
      </Suspense>

      {/* ── Growth & Engagement ───────────────────────────── */}
      <Suspense fallback={<CardGridSkeleton cols={3} count={3} />}>
        <GrowthSection />
      </Suspense>

      {/* ── Fitness Benchmarks ────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <FitnessBenchmarksSection />
      </Suspense>

      {/* ── Pre-Workout UX ────────────────────────────────── */}
      <Suspense fallback={<CardGridSkeleton cols={5} count={5} />}>
        <PreWorkoutUXSection />
      </Suspense>

      {/* ── Sharing ───────────────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <SharingSectionAsync />
      </Suspense>

      {/* ── Strava ────────────────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <StravaSectionAsync />
      </Suspense>

      {/* ── Heart Rate ────────────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <HeartRateSectionAsync />
      </Suspense>

      {/* ── Platforms + Countries ──────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <GeographySection />
      </Suspense>

      {/* ── App Versions ──────────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <AppVersionsSectionAsync />
      </Suspense>

      {/* ── Onboarding Funnel ─────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <OnboardingFunnelSection />
      </Suspense>

      {/* ── Workout Retention ─────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <RunLadderSection />
      </Suspense>

      {/* ── Trends ────────────────────────────────────────── */}
      <Suspense fallback={
        <>
          <ChartSkeleton />
          <ChartSkeleton />
        </>
      }>
        <TrendsSection />
      </Suspense>

      {/* ── Drilldowns ─────────────────────────────────────── */}
      <Suspense fallback={<SectionSkeleton />}>
        <DrilldownsSection />
      </Suspense>
    </div>
  );
}
