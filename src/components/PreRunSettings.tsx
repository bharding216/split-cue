/**
 * PreRunSettings — compact settings summary shown before starting a workout.
 * Displays current GPS, audio cue, and tracking settings with quick toggles,
 * expandable into a full settings sheet.
 *
 * Recording and announcing are independent: GPS/HR toggles control tracking,
 * and Audio Guidance controls what the runner hears.
 */

import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Switch } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { DEFAULT_SETTINGS, type AppSettings, type AudioCueMode } from '../workout/workoutTypes';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { hapticTap } from '../audio/haptics';
import { cueDistanceLabel, paceCuesEnabled } from '../audio/cueSchedule';
import type { HrAnnouncementFrequency, ProgressCueBasis } from '../pace/paceTypes';
import {
  CueBasisToggle,
  CueDistanceChips,
  PACE_CUE_FREQUENCY_OPTIONS,
  PROGRESS_TIME_OPTIONS,
  TimeStepChips,
} from './CueScheduleControls';

const HR_FREQ_OPTIONS: { value: HrAnnouncementFrequency; label: string }[] = [
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 180, label: '3 min' },
  { value: 300, label: '5 min' },
];

const PACE_BASIS_OPTIONS: readonly ProgressCueBasis[] = ['time', 'distance'];
const PACE_FREQUENCY_STEPS = PACE_CUE_FREQUENCY_OPTIONS.filter((o) => o.value !== 0);

interface PreRunSettingsProps {
  settings: AppSettings;
  onUpdate: (partial: Partial<AppSettings>) => void;
  hasDistanceFeature: boolean;
}

const AUDIO_MODES: { value: AudioCueMode; label: string }[] = [
  { value: 'voice', label: 'Voice' },
  { value: 'beeps', label: 'Beeps' },
  { value: 'both', label: 'Voice + Beeps' },
  { value: 'silent', label: 'Silent' },
];

export function PreRunSettings({ settings, onUpdate, hasDistanceFeature }: PreRunSettingsProps) {
  const [expanded, setExpanded] = useState(false);

  const audioCueLabel =
    AUDIO_MODES.find((m) => m.value === settings.audioCueMode)?.label ?? 'Silent';

  const cueLabel = (() => {
    if (settings.audioCueMode !== 'voice' && settings.audioCueMode !== 'both') return null;
    const v = settings.timeRemainingInterval;
    const timeLabel = v === 0 ? null : v >= 60 ? `${v / 60} min` : `${v}s`;
    const distanceLabel =
      settings.progressCueDistance === 'off'
        ? null
        : cueDistanceLabel(settings.progressCueDistance, settings.paceUnit);
    if (settings.progressCueBasis === 'distance') return distanceLabel;
    if (settings.progressCueBasis === 'time') return timeLabel;
    if (timeLabel && distanceLabel) return `${timeLabel} / ${distanceLabel}`;
    return timeLabel ?? distanceLabel;
  })();

  const speaksProgress = settings.audioCueMode === 'voice' || settings.audioCueMode === 'both';
  const paceCuesOn = paceCuesEnabled(settings);

  const paceChipLabel = (() => {
    if (settings.audioCueMode === 'silent' || !settings.paceAnnounceEnabled || !paceCuesOn) {
      return null;
    }
    const v = settings.paceCueFrequency;
    const timeLabel = v === 0 ? null : v >= 60 ? `${v / 60} min` : `${v}s`;
    const distanceLabel =
      settings.paceCueDistance === 'off'
        ? null
        : cueDistanceLabel(settings.paceCueDistance, settings.paceUnit);
    const step =
      settings.paceCueBasis === 'distance'
        ? distanceLabel
        : settings.paceCueBasis === 'time'
          ? timeLabel
          : [timeLabel, distanceLabel].filter(Boolean).join(' / ');
    return step ? `Pace ${step}` : null;
  })();

  return (
    <View style={styles.container}>
      {/* Summary row */}
      <TouchableOpacity
        style={styles.summaryRow}
        onPress={() => setExpanded(!expanded)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={styles.summaryHeader}>
          <Text style={styles.summaryTitle}>Run Settings</Text>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={Colors.textMuted}
          />
        </View>
        <View style={styles.summaryGrid}>
          <View style={styles.summaryItem}>
            <Ionicons
              name="navigate"
              size={14}
              color={settings.paceTrackingEnabled ? Colors.primary : Colors.textMuted}
            />
            <Text style={[styles.summaryItemText, settings.paceTrackingEnabled && styles.summaryItemTextActive]}>
              GPS {settings.paceTrackingEnabled ? 'On' : 'Off'}
            </Text>
          </View>
          {settings.hrRecordEnabled && (
            <View style={styles.summaryItem}>
              <Ionicons name="heart" size={14} color={Colors.danger} />
              <Text style={[styles.summaryItemText, styles.summaryItemTextActive]}>
                HR {settings.hrAnnounceEnabled
                  ? `Announce ${HR_FREQ_OPTIONS.find((o) => o.value === settings.hrAnnouncementFrequency)?.label ?? ''}`
                  : 'Record'}
              </Text>
            </View>
          )}
          {settings.distanceCalloutEnabled && settings.paceTrackingEnabled && (
            <View style={styles.summaryItem}>
              <Ionicons name="navigate-outline" size={14} color={Colors.primary} />
              <Text style={[styles.summaryItemText, styles.summaryItemTextActive]}>
                Total Distance Announcements
              </Text>
            </View>
          )}
          {settings.timeCalloutEnabled && (
            <View style={styles.summaryItem}>
              <Ionicons name="time-outline" size={14} color={Colors.primary} />
              <Text style={[styles.summaryItemText, styles.summaryItemTextActive]}>
                Total Time Announcements
              </Text>
            </View>
          )}
          <View style={styles.summaryItem}>
            <Ionicons
              name={settings.audioCueMode === 'silent' ? 'volume-mute' : 'volume-high'}
              size={14}
              color={settings.audioCueMode !== 'silent' ? Colors.primary : Colors.textMuted}
            />
            <Text style={[styles.summaryItemText, settings.audioCueMode !== 'silent' && styles.summaryItemTextActive]}>
              {audioCueLabel}
            </Text>
          </View>
          {cueLabel && (
            <View style={styles.summaryItem}>
              <Ionicons
                name={settings.progressCueBasis === 'distance' ? 'map-outline' : 'time-outline'}
                size={14}
                color={Colors.primary}
              />
              <Text style={[styles.summaryItemText, styles.summaryItemTextActive]}>
                Progress {cueLabel}
              </Text>
            </View>
          )}
          {paceChipLabel && (
            <View style={styles.summaryItem}>
              <Ionicons name="speedometer-outline" size={14} color={Colors.primary} />
              <Text style={[styles.summaryItemText, styles.summaryItemTextActive]}>{paceChipLabel}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>

      {/* Expanded settings */}
      {expanded && (
        <View style={styles.expandedContent}>
          {/* GPS tracking — simple toggle */}
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Ionicons name="navigate" size={18} color={Colors.textSecondary} />
              <Text style={styles.settingLabel}>GPS tracking</Text>
            </View>
            <Switch
              value={settings.paceTrackingEnabled}
              onValueChange={(on) => {
                hapticTap();
                onUpdate({ paceTrackingEnabled: on });
              }}
              trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
              thumbColor={Colors.white}
            />
          </View>

          {/* Heart rate — simple toggle */}
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Ionicons name="heart" size={18} color={Colors.textSecondary} />
              <Text style={styles.settingLabel}>Heart rate</Text>
            </View>
            <Switch
              value={settings.hrRecordEnabled}
              onValueChange={(on) => {
                hapticTap();
                onUpdate({ hrRecordEnabled: on });
              }}
              trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
              thumbColor={Colors.white}
            />
          </View>

          {/* Audio cues */}
          <View style={styles.audioSettingRow}>
            <View style={styles.settingInfo}>
              <Ionicons name="volume-high" size={18} color={Colors.textSecondary} />
              <Text style={styles.settingLabel}>Audio cues</Text>
            </View>
            <View style={styles.audioModeRow}>
              {AUDIO_MODES.map(({ value, label }) => (
                <TouchableOpacity
                  key={value}
                  style={[styles.audioChip, settings.audioCueMode === value && styles.audioChipActive]}
                  onPress={() => {
                    hapticTap();
                    onUpdate({ audioCueMode: value });
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.audioChipText, settings.audioCueMode === value && styles.audioChipTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Interval progress (spoken, so only with voice) */}
          {speaksProgress && (
            <>
              <View style={styles.settingRow}>
                <View style={styles.settingInfo}>
                  <Ionicons name="time-outline" size={18} color={Colors.textSecondary} />
                  <Text style={styles.settingLabel}>Interval progress</Text>
                </View>
              </View>
              <View style={styles.paceScheduleControls}>
                <CueBasisToggle<ProgressCueBasis>
                  value={settings.progressCueBasis}
                  options={PACE_BASIS_OPTIONS}
                  onChange={(progressCueBasis) => onUpdate({ progressCueBasis })}
                />
                {settings.progressCueBasis === 'time' && (
                  <TimeStepChips
                    value={settings.timeRemainingInterval}
                    options={PROGRESS_TIME_OPTIONS}
                    onChange={(timeRemainingInterval) => onUpdate({ timeRemainingInterval })}
                  />
                )}
                {settings.progressCueBasis === 'distance' && (
                  <CueDistanceChips
                    value={settings.progressCueDistance}
                    unit={settings.paceUnit}
                    onChange={(progressCueDistance) => onUpdate({ progressCueDistance })}
                  />
                )}
              </View>
            </>
          )}

          {/* Pace announcements */}
          {settings.paceTrackingEnabled && speaksProgress && (
            <>
              <View style={styles.settingRow}>
                <View style={styles.settingInfo}>
                  <Ionicons name="megaphone-outline" size={18} color={Colors.textSecondary} />
                  <Text style={styles.settingLabel}>Pace announcements</Text>
                </View>
                <Switch
                  value={settings.paceAnnounceEnabled && paceCuesOn}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdate(
                      v
                        ? {
                            paceAnnounceEnabled: true,
                            paceCueFrequency:
                              settings.paceCueFrequency || DEFAULT_SETTINGS.paceCueFrequency,
                            paceCueDistance:
                              settings.paceCueDistance === 'off'
                                ? DEFAULT_SETTINGS.paceCueDistance
                                : settings.paceCueDistance,
                          }
                        : { paceAnnounceEnabled: false },
                    );
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>

              {settings.paceAnnounceEnabled && paceCuesOn && (
                <View style={styles.paceScheduleControls}>
                  <CueBasisToggle<ProgressCueBasis>
                    value={settings.paceCueBasis}
                    options={PACE_BASIS_OPTIONS}
                    onChange={(paceCueBasis) =>
                      onUpdate(
                        paceCueBasis === 'time'
                          ? {
                              paceCueBasis,
                              paceCueFrequency:
                                settings.paceCueFrequency || DEFAULT_SETTINGS.paceCueFrequency,
                            }
                          : {
                              paceCueBasis,
                              paceCueDistance:
                                settings.paceCueDistance === 'off'
                                  ? DEFAULT_SETTINGS.paceCueDistance
                                  : settings.paceCueDistance,
                            },
                      )
                    }
                  />
                  {settings.paceCueBasis === 'time' && (
                    <TimeStepChips
                      value={settings.paceCueFrequency}
                      options={PACE_FREQUENCY_STEPS}
                      onChange={(paceCueFrequency) => onUpdate({ paceCueFrequency })}
                    />
                  )}
                  {settings.paceCueBasis === 'distance' && (
                    <CueDistanceChips
                      value={settings.paceCueDistance}
                      unit={settings.paceUnit}
                      onChange={(paceCueDistance) => onUpdate({ paceCueDistance })}
                    />
                  )}
                </View>
              )}
            </>
          )}

          {hasDistanceFeature && !settings.paceTrackingEnabled && (
            <View style={styles.hintRow}>
              <Ionicons name="warning-outline" size={16} color={Colors.warning} />
              <Text style={styles.hintText}>
                This workout has distance intervals that require GPS tracking. Enable GPS in Pace settings for distance intervals to work.
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    overflow: 'hidden',
  },
  summaryRow: {
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  summaryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surfaceLight,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: BorderRadius.sm,
  },
  summaryItemText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  summaryItemTextActive: {
    color: Colors.primary,
  },
  expandedContent: {
    padding: Spacing.md,
    paddingTop: 0,
    gap: Spacing.sm,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
  },
  settingInfo: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginRight: Spacing.sm,
  },
  settingLabel: {
    flexShrink: 1,
    fontSize: FontSize.sm,
    color: Colors.textPrimary,
    fontWeight: '500',
  },
  paceScheduleControls: {
    marginTop: -Spacing.sm,
    paddingLeft: 18 + Spacing.sm,
  },
  audioSettingRow: {
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  audioModeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  audioChip: {
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceLight,
  },
  audioChipActive: {
    backgroundColor: Colors.primary + '20',
  },
  audioChipText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  audioChipTextActive: {
    color: Colors.primary,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  hintText: {
    fontSize: FontSize.xs,
    color: Colors.accent,
    flex: 1,
  },
});
