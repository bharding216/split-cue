/**
 * Per-segment Audio Guidance screen.
 *
 * Shows all segment-level audio settings with per-setting inheritance.
 * Unchanged settings display "Default · <global value>" and inherit from
 * global preferences. Changing any setting creates a sparse override;
 * resetting it removes the override and restores inheritance.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Switch,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  Segment,
  SegmentAudioOverrides,
  defaultSegmentLabel,
  TimeRemainingInterval,
  segmentToIntervalType,
} from '../../../../../../../src/workout/workoutTypes';
import type {
  PaceCueFrequency,
  HrAnnouncementFrequency,
} from '../../../../../../../src/pace/paceTypes';
import { loadSettings } from '../../../../../../../src/workout/workoutStorage';
import {
  findConfigureBlock,
  findInnerSegment,
  useConfigureSession,
} from '../../../../../../../src/workout/configureSession';
import {
  overrideCount,
} from '../../../../../../../src/audio/segmentAudioResolver';
import { cueDistanceLabel } from '../../../../../../../src/audio/cueSchedule';
import {
  CueBasisToggle,
  CueDistanceChips,
  PROGRESS_CUE_BASES,
} from '../../../../../../../src/components/CueScheduleControls';
import CollapsibleSection from '../../../../../../../src/components/CollapsibleSection';
import { Colors, Spacing, FontSize, BorderRadius, intervalColor } from '../../../../../../../src/constants/theme';
import { hapticTap } from '../../../../../../../src/audio/haptics';

/* ── Constants ── */

const WARNING_OPTIONS = [3, 5, 10, 15, 30];

const TIME_REMAINING_OPTIONS: { value: TimeRemainingInterval; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 45, label: '45s' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
];

const CUE_FREQUENCY_OPTIONS: { value: PaceCueFrequency; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 45, label: '45s' },
  { value: 60, label: '1 min' },
  { value: 90, label: '1:30' },
  { value: 120, label: '2 min' },
];

const HR_FREQ_OPTIONS: { value: HrAnnouncementFrequency; label: string }[] = [
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 180, label: '3 min' },
  { value: 300, label: '5 min' },
];

/* ── Helpers ── */

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function formatTarget(segment: Segment): string {
  const parts: string[] = [];
  if (segment.target.type === 'time' && segment.target.durationSeconds) {
    const m = Math.floor(segment.target.durationSeconds / 60);
    const s = segment.target.durationSeconds % 60;
    parts.push(s > 0 ? `${m}:${s.toString().padStart(2, '0')}` : `${m}:00`);
  }
  if (segment.intensity) parts.push(segment.intensity.charAt(0).toUpperCase() + segment.intensity.slice(1));
  if (segment.hrTargetZone != null) parts.push(`Zone ${segment.hrTargetZone}`);
  return parts.join(' \u00b7 ');
}

function countdownSummary(seconds: number[]): string {
  return seconds.map((s) => `${s} sec`).join(', ');
}

function progressSummaryShort(settings: AppSettings): string {
  const basis = settings.progressCueBasis === 'auto' ? 'Automatic' : settings.progressCueBasis === 'time' ? 'By time' : 'By distance';
  const parts: string[] = [basis];
  if (settings.progressCueBasis !== 'distance' && settings.timeRemainingInterval > 0) {
    const opt = TIME_REMAINING_OPTIONS.find((o) => o.value === settings.timeRemainingInterval);
    if (opt) parts.push(opt.label);
  }
  if (settings.progressCueBasis !== 'time') {
    parts.push(cueDistanceLabel(settings.progressCueDistance, settings.paceUnit));
  }
  return parts.join(' \u00b7 ');
}

function paceSummaryShort(settings: AppSettings): string {
  if (!settings.paceAnnounceEnabled) return 'Off';
  const basis = settings.paceCueBasis === 'auto' ? 'Automatic' : settings.paceCueBasis === 'time' ? 'By time' : 'By distance';
  const parts: string[] = [basis];
  if (settings.paceCueBasis !== 'distance') {
    const freq = CUE_FREQUENCY_OPTIONS.find((o) => o.value === settings.paceCueFrequency);
    if (freq && freq.value > 0) parts.push(freq.label);
  }
  if (settings.paceCueBasis !== 'time') {
    parts.push(cueDistanceLabel(settings.paceCueDistance, settings.paceUnit));
  }
  return parts.join(' \u00b7 ');
}

function hrSummaryShort(settings: AppSettings): string {
  if (!settings.hrAnnounceEnabled) return 'Off';
  const freq = HR_FREQ_OPTIONS.find((o) => o.value === settings.hrAnnouncementFrequency);
  return freq ? `Every ${freq.label}` : 'On';
}

/* ── Component ── */

export default function SegmentAudioScreen() {
  const params = useLocalSearchParams<{
    blockId?: string | string[];
    segmentId?: string | string[];
  }>();
  const blockId = firstParam(params.blockId);
  const segmentId = firstParam(params.segmentId);
  const { workout, latestRef, updateBlock } = useConfigureSession();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    loadSettings().then(setSettings);
  }, []);

  const liveWorkout = latestRef.current ?? workout;
  const group = findConfigureBlock(liveWorkout, blockId);
  const inner = group?.blockType === 'repeat' ? findInnerSegment(group, segmentId) : undefined;
  const segment = inner?.segment;
  const overrides = segment?.audioOverrides;
  const count = overrideCount(overrides);

  const updateOverrides = useCallback((next: SegmentAudioOverrides | undefined) => {
    if (!blockId || !inner || group?.blockType !== 'repeat') return;
    updateBlock(blockId, (current) => {
      if (current.blockType !== 'repeat') return current;
      const blocks = [...current.blocks];
      const seg = blocks[inner.index];
      if (seg.blockType !== 'segment') return current;
      const cleaned = next && Object.keys(next).length > 0 ? next : undefined;
      blocks[inner.index] = { ...seg, audioOverrides: cleaned };
      return { ...current, blocks };
    });
  }, [blockId, inner, group, updateBlock]);

  const setOverride = useCallback(<K extends keyof SegmentAudioOverrides>(
    key: K,
    value: SegmentAudioOverrides[K],
  ) => {
    const current = overrides ?? {};
    updateOverrides({ ...current, [key]: value });
  }, [overrides, updateOverrides]);

  const clearOverride = useCallback((key: keyof SegmentAudioOverrides) => {
    if (!overrides) return;
    const next = { ...overrides };
    delete next[key];
    updateOverrides(next);
  }, [overrides, updateOverrides]);

  const clearAllOverrides = useCallback(() => {
    updateOverrides(undefined);
  }, [updateOverrides]);

  if (!segment) return null;

  const segColor = intervalColor(segmentToIntervalType(segment.segmentType, segment.intensity));
  const segLabel = segment.label || defaultSegmentLabel(segment.segmentType);
  const targetText = formatTarget(segment);
  const backTitle = 'Segment';

  return (
    <>
      <Stack.Screen options={{ title: 'Audio Guidance', headerBackTitle: backTitle }} />
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>

        {/* Segment context */}
        <View style={styles.segmentBadge}>
          <View style={[styles.segDot, { backgroundColor: segColor }]} />
          <Text style={styles.segLabel}>{segLabel}</Text>
        </View>
        {targetText ? <Text style={styles.segTarget}>{targetText}</Text> : null}

        {/* Inheritance banner */}
        <TouchableOpacity
          style={styles.inheritanceBanner}
          activeOpacity={count > 0 ? 0.7 : 1}
          onPress={count > 0 ? () => { hapticTap(); clearAllOverrides(); } : undefined}
        >
          <Ionicons
            name={count > 0 ? 'options-outline' : 'sparkles-outline'}
            size={18}
            color={count > 0 ? Colors.warning : Colors.primary}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.inheritanceTitle, count > 0 && { color: Colors.warning }]}>
              {count > 0
                ? `${count} custom ${count === 1 ? 'setting' : 'settings'}`
                : 'Using global defaults'}
            </Text>
            <Text style={styles.inheritanceDesc}>
              {count > 0
                ? 'Tap to reset all to global defaults.'
                : 'Customize what you hear during this segment. All other settings follow your global preferences.'}
            </Text>
          </View>
        </TouchableOpacity>

        {/* ═══ SEGMENT CUES ═══ */}
        <Text style={styles.sectionTitle}>Segment Cues</Text>

        {/* Segment transitions */}
        <OverrideRow
          title="Segment transitions"
          icon="swap-horizontal-outline"
          isOverridden={overrides?.transitionCue != null}
          defaultSummary={settings.transitionCueEnabled ? 'On' : 'Off'}
          overrideSummary={overrides?.transitionCue?.enabled ? 'On' : 'Off'}
          onReset={() => clearOverride('transitionCue')}
        >
          <View style={styles.switchInner}>
            <Text style={styles.innerLabel}>Play transition cues</Text>
            <Switch
              value={overrides?.transitionCue?.enabled ?? settings.transitionCueEnabled}
              onValueChange={(v) => { hapticTap(); setOverride('transitionCue', { enabled: v }); }}
              trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
              thumbColor={Colors.white}
            />
          </View>
        </OverrideRow>

        {/* Countdown warnings */}
        <OverrideRow
          title="Countdown warnings"
          icon="timer-outline"
          isOverridden={overrides?.countdownWarnings != null}
          defaultSummary={countdownSummary(settings.countdownWarningSeconds)}
          overrideSummary={overrides?.countdownWarnings ? countdownSummary(overrides.countdownWarnings.seconds) : undefined}
          onReset={() => clearOverride('countdownWarnings')}
        >
          <View style={styles.chipRow}>
            {WARNING_OPTIONS.map((sec) => {
              const currentSeconds = overrides?.countdownWarnings?.seconds ?? settings.countdownWarningSeconds;
              const isSelected = currentSeconds.includes(sec);
              return (
                <TouchableOpacity
                  key={sec}
                  style={[styles.chip, isSelected && styles.chipActive]}
                  onPress={() => {
                    hapticTap();
                    let next: number[];
                    if (isSelected) {
                      next = currentSeconds.filter((s) => s !== sec);
                    } else {
                      next = [...currentSeconds, sec].sort((a, b) => a - b);
                    }
                    if (next.length === 0) return;
                    setOverride('countdownWarnings', { seconds: next });
                  }}
                  activeOpacity={0.7}
                >
                  {isSelected && <Ionicons name="checkmark" size={14} color={Colors.primary} />}
                  <Text style={[styles.chipLabel, isSelected && styles.chipLabelActive]}>{sec}s</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </OverrideRow>

        {/* Segment progress */}
        {(() => {
          const globalOn = settings.timeRemainingInterval !== 0 || settings.progressCueDistance !== 'off';
          const effectivelyOn = overrides?.segmentProgress
            ? overrides.segmentProgress.mode !== 'off'
            : globalOn;
          const eBasis = overrides?.segmentProgress?.basis ?? settings.progressCueBasis;
          const eTime = overrides?.segmentProgress?.timeInterval ?? settings.timeRemainingInterval;
          const eDist = overrides?.segmentProgress?.distancePreset ?? settings.progressCueDistance;
          const ensureOverride = () => {
            if (!overrides?.segmentProgress) {
              setOverride('segmentProgress', {
                mode: 'custom',
                basis: settings.progressCueBasis,
                timeInterval: settings.timeRemainingInterval || 60,
                distancePreset: settings.progressCueDistance === 'off' ? 'full' : settings.progressCueDistance,
              });
            }
          };
          return (
            <OverrideRow
              title="Segment progress"
              icon="analytics-outline"
              isOverridden={overrides?.segmentProgress != null}
              defaultSummary={progressSummaryShort(settings)}
              overrideSummary={overrides?.segmentProgress?.mode === 'off' ? 'Off' : undefined}
              onReset={() => clearOverride('segmentProgress')}
            >
              <View style={styles.switchInner}>
                <Text style={styles.innerLabel}>Enable progress cues</Text>
                <Switch
                  value={effectivelyOn}
                  onValueChange={(on) => {
                    hapticTap();
                    if (on) {
                      setOverride('segmentProgress', {
                        mode: 'custom',
                        basis: settings.progressCueBasis,
                        timeInterval: settings.timeRemainingInterval || 60,
                        distancePreset: settings.progressCueDistance === 'off' ? 'full' : settings.progressCueDistance,
                      });
                    } else {
                      setOverride('segmentProgress', { mode: 'off' });
                    }
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
              {effectivelyOn && (
                <>
                  <View style={{ marginTop: Spacing.sm }}>
                    <CueBasisToggle
                      value={eBasis}
                      options={PROGRESS_CUE_BASES}
                      onChange={(basis) => { ensureOverride(); setOverride('segmentProgress', { ...(overrides?.segmentProgress ?? { mode: 'custom' }), basis }); }}
                    />
                  </View>
                  {eBasis !== 'distance' && (
                    <View style={styles.chipRow}>
                      {TIME_REMAINING_OPTIONS.filter((o) => o.value !== 0).map((opt) => (
                        <TouchableOpacity
                          key={opt.value}
                          style={[styles.chip, eTime === opt.value && styles.chipActive]}
                          onPress={() => { hapticTap(); ensureOverride(); setOverride('segmentProgress', { ...(overrides?.segmentProgress ?? { mode: 'custom' }), timeInterval: opt.value }); }}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.chipLabel, eTime === opt.value && styles.chipLabelActive]}>{opt.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                  {eBasis !== 'time' && (
                    <CueDistanceChips
                      value={eDist === 'off' ? 'full' : eDist}
                      unit={settings.paceUnit}
                      onChange={(preset) => { ensureOverride(); setOverride('segmentProgress', { ...(overrides?.segmentProgress ?? { mode: 'custom' }), distancePreset: preset }); }}
                    />
                  )}
                </>
              )}
            </OverrideRow>
          );
        })()}

        {/* ═══ PERFORMANCE ANNOUNCEMENTS ═══ */}
        <Text style={styles.sectionTitle}>Performance Announcements</Text>

        {/* Pace announcements */}
        {(() => {
          const effectivelyOn = overrides?.paceAnnouncements
            ? overrides.paceAnnouncements.mode !== 'off'
            : settings.paceAnnounceEnabled;
          const eBasis = overrides?.paceAnnouncements?.basis ?? settings.paceCueBasis;
          const eFreq = overrides?.paceAnnouncements?.frequency ?? settings.paceCueFrequency;
          const eDist = overrides?.paceAnnouncements?.distancePreset ?? settings.paceCueDistance;
          const ensureOverride = () => {
            if (!overrides?.paceAnnouncements) {
              setOverride('paceAnnouncements', {
                mode: 'custom',
                basis: settings.paceCueBasis,
                frequency: settings.paceCueFrequency,
                distancePreset: settings.paceCueDistance,
              });
            }
          };
          return (
            <OverrideRow
              title="Pace"
              icon="speedometer-outline"
              isOverridden={overrides?.paceAnnouncements != null}
              defaultSummary={paceSummaryShort(settings)}
              overrideSummary={overrides?.paceAnnouncements?.mode === 'off' ? 'Off' : undefined}
              onReset={() => clearOverride('paceAnnouncements')}
            >
              <View style={styles.switchInner}>
                <Text style={styles.innerLabel}>Announce pace</Text>
                <Switch
                  value={effectivelyOn}
                  onValueChange={(on) => {
                    hapticTap();
                    if (on) {
                      setOverride('paceAnnouncements', {
                        mode: 'custom',
                        basis: settings.paceCueBasis,
                        frequency: settings.paceCueFrequency,
                        distancePreset: settings.paceCueDistance,
                      });
                    } else {
                      setOverride('paceAnnouncements', { mode: 'off' });
                    }
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
              {effectivelyOn && (
                <>
                  <View style={{ marginTop: Spacing.sm }}>
                    <CueBasisToggle
                      value={eBasis}
                      options={PROGRESS_CUE_BASES}
                      onChange={(basis) => { ensureOverride(); setOverride('paceAnnouncements', { ...(overrides?.paceAnnouncements ?? { mode: 'custom' }), basis }); }}
                    />
                  </View>
                  {eBasis !== 'distance' && (
                    <View style={styles.chipRow}>
                      {CUE_FREQUENCY_OPTIONS.map((opt) => (
                        <TouchableOpacity
                          key={opt.value}
                          style={[styles.chip, eFreq === opt.value && styles.chipActive]}
                          onPress={() => { hapticTap(); ensureOverride(); setOverride('paceAnnouncements', { ...(overrides?.paceAnnouncements ?? { mode: 'custom' }), frequency: opt.value }); }}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.chipLabel, eFreq === opt.value && styles.chipLabelActive]}>{opt.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                  {eBasis !== 'time' && (
                    <CueDistanceChips
                      value={eDist}
                      unit={settings.paceUnit}
                      onChange={(preset) => { ensureOverride(); setOverride('paceAnnouncements', { ...(overrides?.paceAnnouncements ?? { mode: 'custom' }), distancePreset: preset }); }}
                    />
                  )}
                </>
              )}
            </OverrideRow>
          );
        })()}

        {/* Heart rate announcements */}
        {(() => {
          const effectivelyOn = overrides?.heartRateAnnouncements
            ? overrides.heartRateAnnouncements.mode !== 'off'
            : settings.hrAnnounceEnabled;
          const eFreq = overrides?.heartRateAnnouncements?.frequency ?? settings.hrAnnouncementFrequency;
          const ensureOverride = () => {
            if (!overrides?.heartRateAnnouncements) {
              setOverride('heartRateAnnouncements', {
                mode: 'custom',
                frequency: settings.hrAnnouncementFrequency,
              });
            }
          };
          return (
            <OverrideRow
              title="Heart rate"
              icon="heart-outline"
              isOverridden={overrides?.heartRateAnnouncements != null}
              defaultSummary={hrSummaryShort(settings)}
              overrideSummary={overrides?.heartRateAnnouncements?.mode === 'off' ? 'Off' : undefined}
              onReset={() => clearOverride('heartRateAnnouncements')}
            >
              <View style={styles.switchInner}>
                <Text style={styles.innerLabel}>Announce heart rate</Text>
                <Switch
                  value={effectivelyOn}
                  onValueChange={(on) => {
                    hapticTap();
                    if (on) {
                      setOverride('heartRateAnnouncements', {
                        mode: 'custom',
                        frequency: settings.hrAnnouncementFrequency,
                      });
                    } else {
                      setOverride('heartRateAnnouncements', { mode: 'off' });
                    }
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
              {effectivelyOn && (
                <View style={styles.chipRow}>
                  {HR_FREQ_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[styles.chip, eFreq === opt.value && styles.chipActive]}
                      onPress={() => { hapticTap(); ensureOverride(); setOverride('heartRateAnnouncements', { ...(overrides?.heartRateAnnouncements ?? { mode: 'custom' }), frequency: opt.value }); }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.chipLabel, eFreq === opt.value && styles.chipLabelActive]}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </OverrideRow>
          );
        })()}

      </ScrollView>
    </>
  );
}

/* ── Override Row ── */

function OverrideRow({
  title,
  icon,
  isOverridden,
  defaultSummary,
  overrideSummary,
  onReset,
  children,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  isOverridden: boolean;
  defaultSummary: string;
  overrideSummary?: string;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <CollapsibleSection
      title={title}
      icon={icon}
      summary={isOverridden ? (overrideSummary ?? 'Custom') : `Default \u00b7 ${defaultSummary}`}
    >
      {isOverridden && (
        <TouchableOpacity
          style={styles.resetRow}
          onPress={() => { hapticTap(); onReset(); }}
          activeOpacity={0.7}
        >
          <Ionicons name="refresh-outline" size={14} color={Colors.primary} />
          <Text style={styles.resetText}>Reset to default</Text>
        </TouchableOpacity>
      )}
      {children}
    </CollapsibleSection>
  );
}

/* ── Styles ── */

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  segmentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  segDot: { width: 10, height: 10, borderRadius: 5 },
  segLabel: { fontSize: FontSize.lg, fontWeight: '800', color: Colors.textPrimary },
  segTarget: { fontSize: FontSize.sm, color: Colors.textMuted, marginTop: 2, marginBottom: Spacing.sm },
  inheritanceBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  inheritanceTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.primary,
  },
  inheritanceDesc: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
    lineHeight: 18,
  },
  sectionTitle: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  switchInner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  innerLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.md,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    gap: Spacing.xs,
  },
  chipActive: { borderColor: Colors.primary, backgroundColor: Colors.primary + '18' },
  chipLabel: { fontSize: FontSize.sm, color: Colors.textSecondary, fontWeight: '600' },
  chipLabelActive: { color: Colors.primary },
  resetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  resetText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.primary,
  },
});
