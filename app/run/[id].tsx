/**
 * Run Details screen — the permanent home for a completed workout:
 * performance (stats, route, elevation, splits), reflection (editable
 * tags and notes), achievements, and sharing (Strava, Challenge a Friend).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  useWindowDimensions,
  Share,
  Platform,
  Modal,
} from 'react-native';
import { Paths, File as ExpoFile } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  CompletedWorkout,
  formatTime,
  generateId,
  WORKOUT_NOTES_MAX_LENGTH,
  type WorkoutDefinition,
} from '../../src/workout/workoutTypes';
import { resolveWorkoutClassification, getClassificationCapabilities, classificationVerbs, classificationLabel } from '../../src/workout/activityType';
import { runningDistanceMeters } from '../../src/workout/runningMetrics';
import { activityBreakdown } from '../../src/workout/activityAccounting';
import {
  loadHistory,
  loadWorkouts,
  loadSettings,
  saveSettings,
  withHistoryLock,
} from '../../src/workout/workoutStorage';
import { setTempWorkout } from '../../src/workout/tempWorkoutCache';
import { DEFAULT_SETTINGS } from '../../src/workout/workoutTypes';
import type { PaceUnit, SplitDistancePreset } from '../../src/pace/paceTypes';
import { RouteMap } from '../../src/components/RouteMap';
import { ElevationProfile } from '../../src/components/ElevationProfile';
import { TerrainSummary } from '../../src/components/TerrainSummary';
import { TagPicker } from '../../src/components/TagPicker';
import { analyzeElevation, aggregateByTerrain } from '../../src/pace/elevationAnalysis';
import {
  computeStats,
  detectNewRecords,
  detectNewAwards,
  type PersonalRecord,
  type AwardBadge,
} from '../../src/stats/personalRecords';
import { NewRecordsBanner } from '../../src/components/PersonalBests';
import { RunSplits } from '../../src/components/RunSplits';
import { HeartRateSection } from '../../src/components/HeartRateSection';
import { useSubscription } from '../../src/contexts/SubscriptionContext';
import { useTrainingPlan } from '../../src/contexts/TrainingPlanContext';
import { firstSearchParam } from '../../src/navigation/runRoutes';
import { activityHref } from '../../src/navigation/activityRoutes';
import { trackHr } from '../../src/analytics/hrEvents';
import { RunWeatherCard } from '../../src/components/RunWeatherCard';
import { attachRunWeather } from '../../src/weather/weatherService';
import { formatDistance, formatPace } from '../../src/units/format';
import { useRunAnnotations } from '../../src/hooks/useRunAnnotations';
import { StravaPushButton } from '../../src/strava/StravaPushButton';
import { useShareSheet, type ShareRequest } from '../../src/components/ShareSheet';
import { formatResultMark, resultOf } from '../../src/sharing/shareText';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../src/constants/theme';
import { useLargeText } from '../../src/hooks/useLargeText';
import { useHeartRateSamples } from '../../src/hooks/useHeartRateSamples';
import { useDeleteCompletedWorkout } from '../../src/hooks/useDeleteCompletedWorkout';
import { CompletedWorkoutActionSheet } from '../../src/components/CompletedWorkoutActionSheet';
import { DELETE_WORKOUT_COPY } from '../../src/workout/deleteCompletedWorkout';
import { isInternalBuild } from '../../src/diagnostics/internalFlags';
import { replayRoute, formatComparison } from '../../src/pace/odometerReplay';
import { exportTrackTestResult, formatTrackTestReport } from '../../src/pace/trackTest';

function formatDateFull(epoch: number): string {
  return new Date(epoch).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTimeOfDay(epoch: number): string {
  return new Date(epoch).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

// ── Reflection ───────────────────────────────────────────────

interface Annotations {
  tags: string[];
  notes: string;
}

/** Editable tags and notes. Mounted only once the run is loaded. */
function ReflectionSection({
  run,
  onChange,
}: {
  run: CompletedWorkout;
  onChange: (annotations: Annotations) => void;
}) {
  const { tags, notes, setTags, setNotes, flush } = useRunAnnotations(run.id, {
    tags: run.tags,
    notes: run.notes,
  });

  return (
    <View style={styles.section}>
      <TagPicker
        selected={tags}
        onChange={(next) => {
          setTags(next);
          onChange({ tags: next, notes });
        }}
      />
      <Text style={styles.notesLabel}>Notes</Text>
      <TextInput
        style={styles.notesInput}
        value={notes}
        onChangeText={(text) => {
          setNotes(text);
          onChange({ tags, notes: text });
        }}
        onBlur={flush}
        placeholder="Weather, how your legs felt, shoes, who you ran with…"
        placeholderTextColor={Colors.textMuted}
        multiline
        maxLength={WORKOUT_NOTES_MAX_LENGTH}
        textAlignVertical="top"
        accessibilityLabel="Workout notes"
      />
    </View>
  );
}

// ── Developer Diagnostics (dev only) ─────────────────────────

function DiagnosticsSection({ run }: { run: CompletedWorkout }) {
  const [trackRefMeters, setTrackRefMeters] = useState('');
  const [exporting, setExporting] = useState(false);
  const [replayText, setReplayText] = useState<string | null>(null);

  const handleReplay = useCallback(() => {
    if (!run.route || run.route.length < 2) return;
    const result = replayRoute(run.route);
    setReplayText(formatComparison(result));
  }, [run.route]);

  const handleExportDiagnostics = useCallback(async () => {
    if (!run.route || exporting) return;
    setExporting(true);
    try {
      const replay = replayRoute(run.route);
      const refMeters = trackRefMeters ? parseFloat(trackRefMeters) : undefined;
      const trackTest =
        refMeters && refMeters > 0
          ? exportTrackTestResult(run, refMeters)
          : undefined;

      const diagnostics = {
        workoutId: run.id,
        workoutName: run.workoutName,
        completedAt: new Date(run.completedAt).toISOString(),
        totalDurationMs: run.totalDurationMs,
        totalDistanceMeters: run.totalDistanceMeters,
        shadowDiagnostics: run.shadowDiagnostics ?? null,
        algorithmComparison: {
          production: replay.production,
          positional: replay.positional,
          rawHaversine: replay.rawHaversine,
          pointCount: replay.meta.pointCount,
        },
        trackTest: trackTest ?? null,
        route: run.route.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          alt: p.alt,
          ts: p.ts,
          dist: p.dist,
          spd: p.spd ?? null,
          acc: p.acc ?? null,
        })),
        accuracyStats: computeAccuracyStats(run.route),
      };

      const json = JSON.stringify(diagnostics, null, 2);
      const fileName = `splitcue-diag-${run.id.slice(0, 8)}-${Date.now()}.json`;
      const file = new ExpoFile(Paths.cache, fileName);
      file.create();
      file.write(json);

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/json',
          dialogTitle: 'Export run diagnostics',
        });
      } else {
        await Share.share({ message: json, title: fileName });
      }
    } catch (e) {
      console.warn('Diagnostics export failed:', e);
    } finally {
      setExporting(false);
    }
  }, [run, trackRefMeters, exporting]);

  const shadow = run.shadowDiagnostics;

  return (
    <View style={devStyles.container}>
      <Text style={devStyles.title}>Diagnostics (dev)</Text>

      {shadow && (
        <View style={devStyles.card}>
          <Text style={devStyles.cardTitle}>Shadow mode results</Text>
          <View style={devStyles.row}>
            <Text style={devStyles.label}>Speed (authoritative)</Text>
            <Text style={devStyles.value}>
              {run.totalDistanceMeters != null ? `${run.totalDistanceMeters.toFixed(1)} m` : '—'}
            </Text>
          </View>
          <View style={devStyles.row}>
            <Text style={devStyles.label}>Positional (shadow)</Text>
            <Text style={devStyles.value}>{shadow.positionalMeters.toFixed(1)} m</Text>
          </View>
          {run.totalDistanceMeters != null && run.totalDistanceMeters > 0 && (
            <View style={devStyles.row}>
              <Text style={devStyles.label}>Difference</Text>
              <Text style={devStyles.value}>
                {(
                  ((shadow.positionalMeters - run.totalDistanceMeters) /
                    run.totalDistanceMeters) *
                  100
                ).toFixed(1)}
                %
              </Text>
            </View>
          )}
          <View style={devStyles.row}>
            <Text style={devStyles.label}>Moving / Stationary</Text>
            <Text style={devStyles.value}>
              {shadow.movingCount} / {shadow.stationaryCount}
            </Text>
          </View>
          {shadow.speedComparisons && shadow.speedComparisons.length > 0 && (
            <View style={devStyles.row}>
              <Text style={devStyles.label}>Speed comparisons</Text>
              <Text style={devStyles.value}>{shadow.speedComparisons.length} windows</Text>
            </View>
          )}
        </View>
      )}

      {run.route && run.route.length >= 2 && (
        <View style={devStyles.card}>
          <Text style={devStyles.cardTitle}>Algorithm replay</Text>
          <TouchableOpacity
            style={devStyles.btn}
            onPress={handleReplay}
            activeOpacity={0.7}
          >
            <Ionicons name="play-outline" size={16} color="#FF6B35" />
            <Text style={devStyles.btnText}>Replay all algorithms</Text>
          </TouchableOpacity>
          {replayText && <Text style={devStyles.mono}>{replayText}</Text>}
        </View>
      )}

      {run.route && run.route.length >= 2 && (
        <View style={devStyles.card}>
          <Text style={devStyles.cardTitle}>Export diagnostics</Text>
          <Text style={devStyles.hint}>
            Optionally enter a known reference distance (e.g. 400 for a track lap) to include track test comparison.
          </Text>
          <TextInput
            style={devStyles.input}
            value={trackRefMeters}
            onChangeText={setTrackRefMeters}
            placeholder="Reference distance (meters)"
            placeholderTextColor={Colors.textMuted}
            keyboardType="numeric"
          />
          <TouchableOpacity
            style={[devStyles.btn, exporting && devStyles.btnDisabled]}
            onPress={handleExportDiagnostics}
            activeOpacity={0.7}
            disabled={exporting}
          >
            <Ionicons
              name="download-outline"
              size={16}
              color={exporting ? Colors.textMuted : '#FF6B35'}
            />
            <Text style={[devStyles.btnText, exporting && devStyles.btnTextDisabled]}>
              {exporting ? 'Exporting…' : 'Export full diagnostics JSON'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function computeAccuracyStats(route: CompletedWorkout['route']) {
  if (!route || route.length === 0) return null;
  const accs = route
    .map((p) => p.acc)
    .filter((a): a is number => a != null && a > 0);
  if (accs.length === 0) return { count: route.length, withAccuracy: 0 };
  accs.sort((a, b) => a - b);
  return {
    count: route.length,
    withAccuracy: accs.length,
    withSpeed: route.filter((p) => p.spd != null && p.spd >= 0).length,
    min: accs[0],
    max: accs[accs.length - 1],
    median: accs[Math.floor(accs.length / 2)],
    mean: accs.reduce((s, v) => s + v, 0) / accs.length,
  };
}

// ── Main Screen ──────────────────────────────────────────────

export default function RunDetailsScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string | string[] }>();
  const router = useRouter();
  const { history } = useTrainingPlan();
  const { width: screenWidth } = useWindowDimensions();
  const large = useLargeText();
  const { tier, loading: subscriptionLoading } = useSubscription();
  const [run, setRun] = useState<CompletedWorkout | null>(null);
  const [paceUnit, setPaceUnit] = useState<PaceUnit>(DEFAULT_SETTINGS.paceUnit);
  const [splitDistance, setSplitDistance] = useState<SplitDistancePreset>(DEFAULT_SETTINGS.splitDistance);
  const [loading, setLoading] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);
  const { requestDelete, deleting } = useDeleteCompletedWorkout();

  const chartWidth = screenWidth - Spacing.lg * 2;
  const headerTitle =
    run?.workoutName?.trim() ||
    firstSearchParam(name)?.trim() ||
    history.find((entry) => entry.id === id)?.workoutName?.trim() ||
    '';

  const [statsRecords, setStatsRecords] = useState<PersonalRecord[]>([]);
  const [runRecords, setRunRecords] = useState<PersonalRecord[]>([]);
  const [runAwards, setRunAwards] = useState<AwardBadge[]>([]);
  const [annotations, setAnnotations] = useState<Annotations>({ tags: [], notes: '' });
  const hrSamples = useHeartRateSamples(run?.heartRate ? run.id : null);
  const isPro = tier === 'pro';
  const { openShare, shareSheet } = useShareSheet();

  const hrViewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!run?.heartRate || subscriptionLoading || hrViewedRef.current === run.id) return;
    hrViewedRef.current = run.id;
    trackHr('hr_analysis_viewed', { is_pro: isPro, has_graph: !!hrSamples });
  }, [run, hrSamples, isPro, subscriptionLoading]);

  useEffect(() => {
    // The lock waits for any write still in flight, such as the feeling
    // picked on the workout-complete screen just before opening this page.
    Promise.all([withHistoryLock(loadHistory), loadSettings()]).then(([history, settings]) => {
      const found = history.find((h) => h.id === id) ?? null;
      setRun(found);
      setPaceUnit(settings.paceUnit);
      setSplitDistance(settings.splitDistance);
      if (found) {
        setAnnotations({ tags: found.tags ?? [], notes: found.notes ?? '' });
        setStatsRecords(computeStats(history, settings.paceUnit).records);
        setRunRecords(detectNewRecords(history, found.id, settings.paceUnit));
        setRunAwards(detectNewAwards(history, found.id));
      }
      setLoading(false);
    });
  }, [id]);

  // Weather is attached asynchronously after the workout is saved, so the
  // initial load often races ahead of the fetch. When weather is expected but
  // missing, re-read the entry after a short delay; if the background fetch
  // still hasn't landed, fetch it directly.
  useEffect(() => {
    if (!run || run.weather || loading) return;
    const activity = resolveWorkoutClassification(run.activityType);
    const { supportsWeather } = getClassificationCapabilities(activity);
    if (!supportsWeather || !run.route || run.route.length === 0) return;

    let cancelled = false;

    const resolve = async () => {
      // Give the background attachRunWeather call time to finish first
      await new Promise((r) => setTimeout(r, 2000));
      if (cancelled) return;

      const history = await withHistoryLock(loadHistory);
      const fresh = history.find((h) => h.id === run.id);
      if (cancelled) return;

      if (fresh?.weather) {
        setRun(fresh);
        return;
      }

      // Background fetch didn't land — fetch weather ourselves
      await attachRunWeather(run).catch(() => {});
      if (cancelled) return;

      const historyRetry = await withHistoryLock(loadHistory);
      const updated = historyRetry.find((h) => h.id === run.id);
      if (!cancelled && updated?.weather) {
        setRun(updated);
      }
    };

    resolve();
    return () => { cancelled = true; };
  }, [run?.id, run?.weather, loading]);

  const activity = useMemo(() => resolveWorkoutClassification(run?.activityType), [run?.activityType]);
  const caps = useMemo(() => getClassificationCapabilities(activity), [activity]);
  const verbs = useMemo(() => classificationVerbs(activity), [activity]);
  const breakdown = useMemo(() => activityBreakdown(run?.splits), [run?.splits]);

  const elevation = useMemo(() => {
    if (!run?.route || run.route.length < 2) return null;
    return analyzeElevation(run.route);
  }, [run?.route]);

  const terrainAggs = useMemo(() => {
    if (!elevation) return [];
    return aggregateByTerrain(elevation.segments);
  }, [elevation]);

  const handleSplitDistanceChange = (preset: SplitDistancePreset) => {
    setSplitDistance(preset);
    loadSettings()
      .then((settings) => saveSettings({ ...settings, splitDistance: preset }))
      .catch(() => {});
  };

  const resolveDefinition = async (): Promise<WorkoutDefinition | null> => {
    if (!run) return null;
    return run.configuration ?? (await loadWorkouts()).find((w) => w.id === run.workoutId) ?? null;
  };

  const handleShare = async (kind: ShareRequest['kind']) => {
    if (!run) return;
    const workout = await resolveDefinition();
    openShare({
      kind,
      workout,
      workoutName: run.workoutName,
      run: { ...run, tags: annotations.tags, notes: annotations.notes },
      replyTo: kind === 'challenge' ? workout?.sharedFrom : undefined,
      surface: 'run_details',
      records: runRecords,
      awards: runAwards,
    });
  };

  const headerMenu = run
    ? () => (
        <TouchableOpacity
          onPress={() => setMenuVisible(true)}
          disabled={deleting}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="More options"
          accessibilityState={{ disabled: deleting, busy: deleting }}
        >
          <Ionicons name="ellipsis-horizontal" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
      )
    : undefined;

  const handleDeleteFromMenu = () => {
    if (!run) return;
    setMenuVisible(false);
    requestDelete(run.id, {
      onDeleted: () => {
        if (router.canGoBack()) router.back();
        else router.replace(activityHref({ view: 'history' }) as any);
      },
    });
  };

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: headerTitle, headerBackTitle: 'Activity' }} />
        <Stack.Screen.BackButton>Activity</Stack.Screen.BackButton>
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      </>
    );
  }

  if (!run) {
    return (
      <>
        <Stack.Screen options={{ title: headerTitle, headerBackTitle: 'Activity' }} />
        <Stack.Screen.BackButton>Activity</Stack.Screen.BackButton>
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={48} color={Colors.textMuted} />
          <Text style={styles.emptyTitle}>Workout not found</Text>
          <Text style={styles.emptyText}>This workout may have been deleted.</Text>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: headerTitle || run.workoutName,
          headerBackTitle: 'Activity',
          headerRight: headerMenu,
        }}
      />
      <Stack.Screen.BackButton>Activity</Stack.Screen.BackButton>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.dateText}>{formatDateFull(run.completedAt)}</Text>
              <Text style={styles.timeText}>Completed at {formatTimeOfDay(run.completedAt)}</Text>
            </View>
            <TouchableOpacity
              onPress={() => handleShare('results')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel="Share run"
              accessibilityRole="button"
            >
              <Ionicons name="share-outline" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>
        </View>

        <Text style={[styles.groupTitle, styles.groupTitleFirst]}>Performance</Text>
        <View style={[styles.statsRow, large && styles.statsRowLarge]}>
          <View style={[styles.statCard, large && styles.statCardLarge]}>
            <Text style={styles.statValue} maxFontSizeMultiplier={MaxFontScale.display}>
              {formatTime(Math.floor(run.totalDurationMs / 1000))}
            </Text>
            <Text style={styles.statLabel}>Duration</Text>
          </View>
          {caps.supportsDistance && (() => {
            const distance = activity === 'multisport'
              ? runningDistanceMeters(run) + (run.walkingDistanceMeters ?? 0)
              : (run.totalDistanceMeters ?? 0);
            return distance > 0 ? (
            <View style={[styles.statCard, large && styles.statCardLarge]}>
              <Text
                style={[styles.statValue, { color: Colors.accent }]}
                maxFontSizeMultiplier={MaxFontScale.display}
              >
                {formatDistance(distance, paceUnit)}
              </Text>
              <Text style={styles.statLabel}>Distance</Text>
            </View>
            ) : null;
          })()}
          {run.splits && run.splits.length > 0 && (
            <View style={[styles.statCard, large && styles.statCardLarge]}>
              <Text style={styles.statValue} maxFontSizeMultiplier={MaxFontScale.display}>
                {run.splits.length}
              </Text>
              <Text style={styles.statLabel}>Splits</Text>
            </View>
          )}
        </View>

        {caps.supportsWeather && run.weather && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Conditions</Text>
            <RunWeatherCard weather={run.weather} paceUnit={paceUnit} />
          </View>
        )}

        {/* Route map — hidden for indoor activities */}
        {run.route && run.route.length >= 2 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Route</Text>
            <RouteMap
              route={run.route}
              splits={run.splits}
              paceUnit={paceUnit}
              height={280}
              records={statsRecords}
              hideTitle
            />
          </View>
        )}

        {/* Elevation — hidden for indoor activities */}
        {elevation && run.route && run.route.length >= 2 && (
          <View style={styles.section}>
            <ElevationProfile
              route={run.route}
              summary={elevation}
              paceUnit={paceUnit}
              width={chartWidth}
              heartRate={hrSamples}
            />
            {terrainAggs.length > 0 && (
              <TerrainSummary aggregates={terrainAggs} paceUnit={paceUnit} />
            )}
          </View>
        )}

        {activity === 'multisport' && breakdown.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Activity breakdown</Text>
            {breakdown.map((leg, index) => (
              <View key={`${leg.activity}-${index}`} style={styles.statCard}>
                <Text style={styles.statLabel}>
                  {leg.activity === 'transition' ? 'Transition' : leg.activity === 'rest' ? 'Rest' : classificationLabel(leg.activity)}
                </Text>
                <Text style={styles.statValue}>{formatTime(Math.floor(leg.durationMs / 1000))}</Text>
                {leg.distanceMeters > 0 && (leg.activity === 'running' || leg.activity === 'walking') && (
                  <Text style={styles.statLabel}>{formatDistance(leg.distanceMeters, paceUnit)}</Text>
                )}
                {leg.activity === 'running' && leg.distanceMeters > 0 && leg.durationMs > 0 && (
                  <Text style={styles.statLabel}>
                    {(() => {
                      const mps = leg.distanceMeters / (leg.durationMs / 1000);
                      if (mps < 0.3) return null;
                      const minPerMile = 1609.344 / mps / 60;
                      return formatPace(minPerMile, paceUnit);
                    })()}
                  </Text>
                )}
                {leg.avgHr != null && (
                  <Text style={styles.statLabel}>{Math.round(leg.avgHr)} bpm avg</Text>
                )}
              </View>
            ))}
          </View>
        )}

        {run.heartRate && (
          <View style={styles.section}>
            <HeartRateSection
              heartRate={run.heartRate}
              samples={hrSamples}
              splits={run.splits}
              width={chartWidth}
              isPro={isPro}
              onUpgrade={() => {
                trackHr('hr_pro_upgrade_clicked', { source: 'run_details' });
                router.push('/paywall');
              }}
            />
          </View>
        )}

        {(caps.supportsGps || caps.supportsPace) && (
        <View style={styles.section}>
          <RunSplits
            intervalSplits={activity === 'multisport' ? run.splits?.filter((split) => split.activityType === 'running' || split.segmentType === 'run' || split.segmentType === 'walk') : run.splits}
            route={run.route}
            paceUnit={paceUnit}
            splitDistance={splitDistance}
            onSplitDistanceChange={handleSplitDistanceChange}
          />
        </View>
        )}
        {(!caps.supportsGps && run.splits && run.splits.length > 1) && (
          <View style={styles.section}>
            <RunSplits
              intervalSplits={run.splits}
              route={undefined}
              paceUnit={paceUnit}
              splitDistance={splitDistance}
              onSplitDistanceChange={handleSplitDistanceChange}
            />
          </View>
        )}

        <Text style={styles.groupTitle}>Reflection</Text>
        <ReflectionSection run={run} onChange={setAnnotations} />

        {(runRecords.length > 0 || runAwards.length > 0) && (
          <>
            <Text style={styles.groupTitle}>Achievements</Text>
            <NewRecordsBanner records={runRecords} awards={runAwards} />
          </>
        )}

        <Text style={styles.groupTitle}>Sharing</Text>
        <StravaPushButton
          completedEntryId={run.id}
          workoutName={run.workoutName}
          workoutId={run.workoutId}
          completedAt={run.completedAt}
          totalDurationMs={run.totalDurationMs}
          totalDistanceMeters={run.totalDistanceMeters}
          route={run.route}
          splits={run.splits}
          heartRate={run.heartRate}
          configuration={run.configuration}
          activityType={run.activityType}
          tags={annotations.tags}
          notes={annotations.notes}
          stravaActivityId={run.stravaActivityId}
        />

        <View style={[styles.actionRow, large && styles.actionRowLarge]}>
          <TouchableOpacity
            style={[styles.actionBtn, large && styles.actionBtnLarge]}
            onPress={() => {
              if (run.templateId) {
                router.push(`/workout/ready/${run.templateId}` as any);
              } else if (run.configuration) {
                const draft = { ...run.configuration, id: generateId(), updatedAt: Date.now() };
                setTempWorkout(draft, {
                  source: 'history_repeat',
                  templateId: run.templateId,
                  originalRunCompletedAt: run.completedAt,
                });
                router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
              } else {
                router.push(`/workout/ready/${run.workoutId}` as any);
              }
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="play" size={16} color={Colors.black} />
            <Text style={styles.actionBtnText}>
              {activity === 'indoor_cycling' ? 'Ride again' : 'Repeat workout'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtnSecondary, large && styles.actionBtnLarge]}
            onPress={() => handleShare('results')}
            activeOpacity={0.7}
          >
            <Ionicons name="share-outline" size={16} color={Colors.textPrimary} />
            <Text style={styles.actionBtnSecondaryText}>Share</Text>
          </TouchableOpacity>
        </View>

        {isInternalBuild && <DiagnosticsSection run={run} />}
      </ScrollView>
      {shareSheet}
      <CompletedWorkoutActionSheet
        visible={menuVisible}
        onDelete={handleDeleteFromMenu}
        onClose={() => setMenuVisible(false)}
      />
      <Modal visible={deleting} transparent animationType="fade" onRequestClose={() => {}}>
        <View style={styles.deletingOverlay} accessibilityRole="progressbar" accessibilityLabel={DELETE_WORKOUT_COPY.deleting}>
          <ActivityIndicator color={Colors.primary} size="large" />
          <Text style={styles.deletingText}>{DELETE_WORKOUT_COPY.deleting}</Text>
        </View>
      </Modal>
    </>
  );
}

// ── Styles ───────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl * 2,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  emptyText: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  header: {
    marginBottom: Spacing.lg,
  },
  dateText: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  timeText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  statsRowLarge: {
    flexDirection: 'column',
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  statCardLarge: {
    flexGrow: 0,
    flexBasis: 'auto',
  },
  statValue: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 2,
  },
  section: {
    marginBottom: Spacing.lg,
  },
  sectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  groupTitle: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: Colors.textMuted,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  groupTitleFirst: {
    marginTop: 0,
  },
  notesLabel: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: Colors.textSecondary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  notesInput: {
    minHeight: 88,
    padding: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    color: Colors.textPrimary,
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  actionRowLarge: {
    flexDirection: 'column',
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.sm + 4,
    borderRadius: BorderRadius.md,
    gap: Spacing.xs,
  },
  actionBtnLarge: {
    flexGrow: 0,
    flexBasis: 'auto',
    paddingHorizontal: Spacing.md,
  },
  actionBtnText: {
    flexShrink: 1,
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.black,
  },
  actionBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceLight,
    paddingVertical: Spacing.sm + 4,
    borderRadius: BorderRadius.md,
    gap: Spacing.xs,
  },
  actionBtnSecondaryText: {
    flexShrink: 1,
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deletingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(10,10,15,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.xl,
  },
  deletingText: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
});

const devStyles = StyleSheet.create({
  container: {
    marginTop: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
    paddingTop: Spacing.md,
  },
  title: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: '#FF6B35',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: '#FF6B35' + '33',
  },
  cardTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  label: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
  },
  value: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: '#FF6B35' + '44',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  btnDisabled: {
    borderColor: Colors.surfaceLight,
  },
  btnText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: '#FF6B35',
  },
  btnTextDisabled: {
    color: Colors.textMuted,
  },
  mono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 10,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    lineHeight: 15,
  },
  hint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginBottom: Spacing.xs,
    lineHeight: 16,
  },
  input: {
    backgroundColor: Colors.background,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    fontSize: FontSize.sm,
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
});
