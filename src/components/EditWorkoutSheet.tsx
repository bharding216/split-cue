/**
 * EditWorkoutSheet — bottom sheet for mid-workout structural editing.
 *
 * Shows completed, current, and upcoming segments with appropriate
 * editing capabilities for each state. Full structural editing
 * (reorder, delete, add) is behind the paused state.
 *
 * Designed for one-handed, mid-run use: large touch targets, clear
 * segmentation, and minimal steps for common actions.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Alert,
  TextInput,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Colors,
  Spacing,
  FontSize,
  BorderRadius,
  MaxFontScale,
  intervalColor,
} from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import { hapticTap } from '../audio/haptics';
import {
  FlatInterval,
  EngineState,
  formatTime,
  isDistanceInterval,
  formatDistanceShort,
  isUntimedInterval,
  type SegmentType,
  SEGMENT_DEFAULTS,
  defaultSegmentLabel,
  segmentToIntervalType,
  intensityToEffort,
} from '../workout/workoutTypes';
import type { SegmentTargetUpdate } from '../workout/midWorkoutEdits';
import type { PaceUnit } from '../pace/paceTypes';
import { useLargeText } from '../hooks/useLargeText';

// ── Quick-add segment presets ────────────────────────────────────────

const QUICK_ADD_PRESETS: { type: SegmentType; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { type: 'run', label: 'Run', icon: 'footsteps-outline' },
  { type: 'recovery', label: 'Recovery', icon: 'leaf-outline' },
  { type: 'walk', label: 'Walk', icon: 'walk-outline' },
  { type: 'cooldown', label: 'Cool Down', icon: 'snow-outline' },
];

// ── Duration adjustment presets ──────────────────────────────────────

const DURATION_ADJUSTMENTS = [
  { delta: -60, label: '−1 min' },
  { delta: -30, label: '−30s' },
  { delta: 30, label: '+30s' },
  { delta: 60, label: '+1 min' },
  { delta: 300, label: '+5 min' },
];

interface EditWorkoutSheetProps {
  visible: boolean;
  onClose: () => void;
  state: EngineState;
  paceUnit: PaceUnit;
  isPaused: boolean;
  onExtendCurrent: (deltaSeconds: number) => boolean;
  onUpdateTargets: (intervalIndex: number, update: SegmentTargetUpdate) => boolean;
  onUpdateMatching: (segmentType: string, update: SegmentTargetUpdate) => void;
  onDeleteUpcoming: (intervalIndex: number) => boolean;
  onDuplicateSegment: (intervalIndex: number) => boolean;
  onAppendSegment: (interval: Omit<FlatInterval, 'index'>) => void;
  onSkip: () => void;
  onPause: () => void;
}

export function EditWorkoutSheet({
  visible,
  onClose,
  state,
  paceUnit,
  isPaused,
  onExtendCurrent,
  onUpdateTargets,
  onUpdateMatching,
  onDeleteUpcoming,
  onDuplicateSegment,
  onAppendSegment,
  onSkip,
  onPause,
}: EditWorkoutSheetProps) {
  const large = useLargeText();
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const completed = useMemo(
    () => state.intervals.filter((_, i) => i < state.currentIndex),
    [state.intervals, state.currentIndex],
  );
  const current = state.intervals[state.currentIndex] ?? null;
  const upcoming = useMemo(
    () => state.intervals.filter((_, i) => i > state.currentIndex && !state.intervals[i].freeRunContinuation),
    [state.intervals, state.currentIndex],
  );

  const handleExtend = useCallback((delta: number) => {
    hapticTap();
    onExtendCurrent(delta);
  }, [onExtendCurrent]);

  const handleSkipCurrent = useCallback(() => {
    hapticTap();
    onSkip();
    onClose();
  }, [onSkip, onClose]);

  const handleDelete = useCallback((index: number) => {
    hapticTap();
    Alert.alert('Remove segment?', 'This segment will be removed from the remaining workout.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => onDeleteUpcoming(index),
      },
    ]);
  }, [onDeleteUpcoming]);

  const handleDuplicate = useCallback((index: number) => {
    hapticTap();
    onDuplicateSegment(index);
  }, [onDuplicateSegment]);

  const handleQuickAdd = useCallback((type: SegmentType) => {
    hapticTap();
    const defaults = SEGMENT_DEFAULTS[type];
    const label = defaultSegmentLabel(type);
    const intervalType = segmentToIntervalType(type, defaults.intensity);
    const effort = intensityToEffort(defaults.intensity);
    const lastInterval = state.intervals[state.intervals.length - 1];
    onAppendSegment({
      type: intervalType,
      durationSeconds: defaults.durationSeconds,
      label,
      effort,
      segmentType: type,
      intensity: defaults.intensity,
      blockNumber: (lastInterval?.blockNumber ?? 0) + 1,
      setNumber: 1,
      totalSets: 1,
      isFirstInSet: true,
      isFirstInBlock: true,
      blockSegments: [{ label, durationSeconds: defaults.durationSeconds }],
      blockIntervalCount: 1,
    });
  }, [state.intervals, onAppendSegment]);

  const handleDurationChange = useCallback((index: number, delta: number) => {
    hapticTap();
    const interval = state.intervals[index];
    const newDuration = Math.max(10, interval.durationSeconds + delta);
    onUpdateTargets(index, { durationSeconds: newDuration });
  }, [state.intervals, onUpdateTargets]);

  const handleApplyToAll = useCallback((index: number, update: SegmentTargetUpdate) => {
    hapticTap();
    const interval = state.intervals[index];
    onUpdateMatching(interval.segmentType, update);
  }, [state.intervals, onUpdateMatching]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} onPress={onClose} activeOpacity={1} />
        <SheetContainer style={[styles.sheet, large && styles.sheetLarge]} onDismiss={onClose}>
          <View style={styles.header}>
            <Text style={styles.headerTitle} maxFontSizeMultiplier={MaxFontScale.display}>
              Edit workout
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close editor"
            >
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Pause required banner for structural editing */}
          {!isPaused && (
            <TouchableOpacity
              style={styles.pauseBanner}
              onPress={() => { hapticTap(); onPause(); }}
              activeOpacity={0.7}
            >
              <Ionicons name="pause-circle-outline" size={18} color={Colors.accent} />
              <Text style={styles.pauseBannerText}>
                Pause to add, remove, or reorder segments
              </Text>
            </TouchableOpacity>
          )}

          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {/* ── Completed segments ── */}
            {completed.length > 0 && (
              <View style={styles.section}>
                <TouchableOpacity
                  style={styles.completedHeader}
                  activeOpacity={0.7}
                >
                  <Ionicons name="checkmark-circle" size={16} color={Colors.primary} />
                  <Text style={styles.completedHeaderText}>
                    {completed.length} completed
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Current segment ── */}
            {current && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>CURRENT</Text>
                <View style={[styles.segmentCard, styles.currentCard]}>
                  <View style={styles.segmentHeader}>
                    <View style={[styles.segmentDot, { backgroundColor: intervalColor(current.type) }]} />
                    <Text style={[styles.segmentLabel, { color: intervalColor(current.type) }]} numberOfLines={1}>
                      {current.label}
                    </Text>
                    <Text style={styles.segmentDuration}>
                      {intervalLengthText(current, paceUnit)}
                    </Text>
                  </View>

                  {/* Targets display */}
                  {(current.targetPace != null || current.targetHeartRate != null) && (
                    <View style={styles.targetRow}>
                      {current.targetPace != null && (
                        <View style={styles.targetChip}>
                          <Ionicons name="speedometer-outline" size={12} color={Colors.accent} />
                          <Text style={styles.targetText}>
                            {formatPaceForDisplay(current.targetPace, paceUnit)}
                          </Text>
                        </View>
                      )}
                      {current.targetHeartRate != null && (
                        <View style={styles.targetChip}>
                          <Ionicons name="heart-outline" size={12} color={Colors.danger} />
                          <Text style={styles.targetText}>{current.targetHeartRate} bpm</Text>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Duration adjustments (only for timed segments) */}
                  {!isUntimedInterval(current) && (
                    <View style={styles.adjustRow}>
                      {DURATION_ADJUSTMENTS.map(({ delta, label }) => (
                        <TouchableOpacity
                          key={label}
                          style={styles.adjustBtn}
                          onPress={() => handleExtend(delta)}
                          activeOpacity={0.7}
                        >
                          <Text style={[
                            styles.adjustBtnText,
                            delta > 0 && styles.adjustBtnTextPositive,
                          ]}>
                            {label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {/* Actions for current segment */}
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={handleSkipCurrent}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="play-skip-forward" size={16} color={Colors.textSecondary} />
                      <Text style={styles.actionBtnText}>Skip</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => handleDuplicate(state.currentIndex)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="copy-outline" size={16} color={Colors.textSecondary} />
                      <Text style={styles.actionBtnText}>Duplicate</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}

            {/* ── Upcoming segments ── */}
            {upcoming.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>UPCOMING</Text>
                {upcoming.map((interval) => {
                  const isEditing = editingIndex === interval.index;
                  return (
                    <View key={interval.index} style={styles.segmentCard}>
                      <TouchableOpacity
                        style={styles.segmentHeader}
                        onPress={() => setEditingIndex(isEditing ? null : interval.index)}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.segmentDot, { backgroundColor: intervalColor(interval.type) }]} />
                        <Text style={styles.segmentLabel} numberOfLines={1}>
                          {interval.label}
                        </Text>
                        <Text style={styles.segmentDuration}>
                          {intervalLengthText(interval, paceUnit)}
                        </Text>
                        <Ionicons
                          name={isEditing ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color={Colors.textMuted}
                        />
                      </TouchableOpacity>

                      {isEditing && (
                        <View style={styles.editPanel}>
                          {/* Duration adjustments */}
                          {!isUntimedInterval(interval) && (
                            <View style={styles.adjustRow}>
                              {DURATION_ADJUSTMENTS.filter(d => d.delta !== 300).map(({ delta, label }) => (
                                <TouchableOpacity
                                  key={label}
                                  style={styles.adjustBtn}
                                  onPress={() => handleDurationChange(interval.index, delta)}
                                  activeOpacity={0.7}
                                >
                                  <Text style={[
                                    styles.adjustBtnText,
                                    delta > 0 && styles.adjustBtnTextPositive,
                                  ]}>
                                    {label}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}

                          <View style={styles.actionRow}>
                            <TouchableOpacity
                              style={styles.actionBtn}
                              onPress={() => handleDuplicate(interval.index)}
                              activeOpacity={0.7}
                            >
                              <Ionicons name="copy-outline" size={16} color={Colors.textSecondary} />
                              <Text style={styles.actionBtnText}>Duplicate</Text>
                            </TouchableOpacity>

                            {/* Apply to all matching */}
                            {upcoming.filter(u => u.segmentType === interval.segmentType).length > 1 && (
                              <TouchableOpacity
                                style={styles.actionBtn}
                                onPress={() => {
                                  const update: SegmentTargetUpdate = {
                                    durationSeconds: interval.durationSeconds,
                                  };
                                  if (interval.targetPace != null) update.targetPace = interval.targetPace;
                                  if (interval.targetHeartRate != null) update.targetHeartRate = interval.targetHeartRate;
                                  handleApplyToAll(interval.index, update);
                                }}
                                activeOpacity={0.7}
                              >
                                <Ionicons name="layers-outline" size={16} color={Colors.accent} />
                                <Text style={[styles.actionBtnText, { color: Colors.accent }]}>
                                  Apply to all {interval.segmentType}
                                </Text>
                              </TouchableOpacity>
                            )}

                            {isPaused && (
                              <TouchableOpacity
                                style={[styles.actionBtn, styles.deleteBtn]}
                                onPress={() => handleDelete(interval.index)}
                                activeOpacity={0.7}
                              >
                                <Ionicons name="trash-outline" size={16} color={Colors.danger} />
                                <Text style={[styles.actionBtnText, { color: Colors.danger }]}>Remove</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* ── Add segment (paused only) ── */}
            {isPaused && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>ADD SEGMENT</Text>
                <View style={styles.quickAddRow}>
                  {QUICK_ADD_PRESETS.map(({ type, label, icon }) => (
                    <TouchableOpacity
                      key={type}
                      style={styles.quickAddBtn}
                      onPress={() => handleQuickAdd(type)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name={icon} size={20} color={Colors.primary} />
                      <Text style={styles.quickAddText}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {/* Total remaining */}
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Remaining</Text>
              <Text style={styles.summaryValue}>
                {formatTime(
                  upcoming.reduce((s, i) => s + i.durationSeconds, 0) +
                  (current && !isUntimedInterval(current) ? current.durationSeconds : 0)
                )}
              </Text>
            </View>
          </ScrollView>
        </SheetContainer>
      </View>
    </Modal>
  );
}

function intervalLengthText(interval: FlatInterval, paceUnit: PaceUnit): string {
  if (interval.openEnded) return 'Open';
  return isDistanceInterval(interval)
    ? formatDistanceShort(interval.distanceMeters!, paceUnit)
    : formatTime(interval.durationSeconds);
}

function formatPaceForDisplay(pace: number, unit: PaceUnit): string {
  const mins = Math.floor(pace);
  const secs = Math.round((pace - mins) * 60);
  const label = unit === 'minPerMile' ? '/mi' : '/km';
  return `${mins}:${secs.toString().padStart(2, '0')}${label}`;
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    maxHeight: '80%',
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  sheetLarge: {
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  pauseBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.accent + '14',
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.accent + '30',
    minHeight: 48,
  },
  pauseBannerText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.accent,
    flex: 1,
  },
  scrollView: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.lg,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.textMuted,
    letterSpacing: 1,
  },
  completedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
  },
  completedHeaderText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  segmentCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    overflow: 'hidden',
  },
  currentCard: {
    borderColor: Colors.primary + '40',
    borderWidth: 1.5,
  },
  segmentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    gap: Spacing.sm,
    minHeight: 52,
  },
  segmentDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  segmentLabel: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  segmentDuration: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  targetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  targetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Colors.surfaceLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.sm,
  },
  targetText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  adjustRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  adjustBtn: {
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
    minWidth: 52,
    alignItems: 'center',
    minHeight: 36,
    justifyContent: 'center',
  },
  adjustBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  adjustBtnTextPositive: {
    color: Colors.primary,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
    minHeight: 36,
  },
  actionBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  deleteBtn: {
    backgroundColor: Colors.danger + '14',
  },
  editPanel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.surfaceLight,
    paddingTop: Spacing.sm,
    gap: Spacing.xs,
  },
  quickAddRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  quickAddBtn: {
    flex: 1,
    minWidth: 70,
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.primary + '30',
    minHeight: 60,
    justifyContent: 'center',
  },
  quickAddText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.primary,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
  },
  summaryLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  summaryValue: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
});
