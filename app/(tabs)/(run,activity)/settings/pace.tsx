/**
 * Pace & Distance settings — GPS tracking and pace smoothing.
 *
 * This screen controls only *what SplitCue measures*. All audio-related
 * preferences (announcements, cue frequency) live in Audio Guidance.
 */

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
} from 'react-native';
import { useFocusEffect, useRouter, useSegments } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  type DistanceAlgorithm,
} from '../../../../src/workout/workoutTypes';
import type { PaceWindowSize } from '../../../../src/pace/paceTypes';
import { loadSettings, saveSettings } from '../../../../src/workout/workoutStorage';
import {
  Colors,
  Spacing,
  FontSize,
  BorderRadius,
} from '../../../../src/constants/theme';
import { hapticTap } from '../../../../src/audio/haptics';
import { isInternalBuild } from '../../../../src/diagnostics/internalFlags';
import { settingsHref } from '../../../../src/navigation/settingsRoutes';
import { useDeviceCapabilities } from '../../../../src/hooks/useDeviceCapabilities';
import { settingsLocationStatus } from '../../../../src/readiness/evaluateWorkoutReadiness';
import { resolveReadinessAction } from '../../../../src/readiness/resolveReadinessAction';
import { SettingsCapabilityHint } from '../../../../src/components/SettingsCapabilityHint';
import {
  requestForegroundLocationAccess,
} from '../../../../src/pace/locationPermission';

const ALGORITHM_OPTIONS: { value: DistanceAlgorithm; label: string; desc: string }[] = [
  { value: 'speed', label: 'Speed integration', desc: 'Production default — Doppler speed × time' },
  { value: 'positional', label: 'Positional Haversine', desc: 'Point-to-point with stationary detection' },
  { value: 'shadow', label: 'Shadow comparison', desc: 'Speed is authoritative, positional runs in parallel for diagnostics' },
];

const WINDOW_OPTIONS: { value: PaceWindowSize; label: string; desc: string }[] = [
  { value: 10, label: '10s — Responsive', desc: 'Best for track sprints' },
  { value: 30, label: '30s — Balanced', desc: 'Good for most runs' },
  { value: 60, label: '60s — Smooth', desc: 'Best for tempo and long runs' },
];

export default function PaceSettingsScreen() {
  const router = useRouter();
  const segments = useSegments();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [smoothingOpen, setSmoothingOpen] = useState(false);
  const { capabilities, refresh } = useDeviceCapabilities();
  const gpsStatus = settingsLocationStatus(capabilities, settings.paceTrackingEnabled);

  useFocusEffect(
    useCallback(() => {
      loadSettings().then(setSettings);
      refresh().catch(() => {});
    }, [refresh]),
  );

  const update = async (partial: Partial<AppSettings>) => {
    const next = { ...settings, ...partial };
    setSettings(next);
    await saveSettings(next);
  };

  const handleGpsToggle = async (on: boolean) => {
    hapticTap();
    await update({ paceTrackingEnabled: on });
    if (!on) return;
    const next = await refresh();
    if (next.location.foreground !== 'granted' && next.location.foreground !== 'blocked') {
      await requestForegroundLocationAccess();
      await refresh();
    }
  };

  const windowOption = WINDOW_OPTIONS.find((o) => o.value === settings.paceWindow) ?? WINDOW_OPTIONS[1];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* ── Tracking ── */}
      <Text style={styles.sectionTitle}>Tracking</Text>

      <View style={styles.settingRow}>
        <Ionicons name="navigate-outline" size={22} color={Colors.textSecondary} />
        <View style={styles.settingBody}>
          <Text style={styles.settingLabel}>GPS tracking</Text>
          <Text style={styles.settingHint}>Track your pace, distance, and route.</Text>
        </View>
        <Switch
          value={settings.paceTrackingEnabled}
          onValueChange={handleGpsToggle}
          trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
          thumbColor={Colors.white}
          accessibilityLabel="GPS tracking"
        />
      </View>

      {settings.paceTrackingEnabled && gpsStatus.kind !== 'off' && gpsStatus.kind !== 'checking' ? (
        <SettingsCapabilityHint
          kind={gpsStatus.kind}
          title={gpsStatus.title}
          description={gpsStatus.description}
          actionLabel={gpsStatus.actionLabel}
          onAction={
            gpsStatus.actionType
              ? () => {
                  resolveReadinessAction(gpsStatus.actionType!).then(() => refresh()).catch(() => {});
                }
              : undefined
          }
        />
      ) : null}

      {settings.paceTrackingEnabled && (
        <>
          {/* Pace smoothing — dropdown style */}
          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => {
              hapticTap();
              setSmoothingOpen(!smoothingOpen);
            }}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Ionicons name="options-outline" size={22} color={Colors.textSecondary} />
            <View style={styles.settingBody}>
              <Text style={styles.settingLabel}>Pace smoothing</Text>
            </View>
            <View style={styles.dropdownValue}>
              <Text style={styles.dropdownValueText}>{windowOption.label}</Text>
              <Ionicons
                name={smoothingOpen ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={Colors.textMuted}
              />
            </View>
          </TouchableOpacity>

          {smoothingOpen && (
            <View style={styles.optionsList}>
              {WINDOW_OPTIONS.map((opt) => {
                const isActive = settings.paceWindow === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.optionRow, isActive && styles.optionRowActive]}
                    onPress={() => {
                      hapticTap();
                      update({ paceWindow: opt.value });
                      setSmoothingOpen(false);
                    }}
                    activeOpacity={0.7}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isActive }}
                  >
                    <View style={styles.optionContent}>
                      <Text style={[styles.optionLabel, isActive && styles.optionLabelActive]}>
                        {opt.label}
                      </Text>
                      <Text style={styles.optionDesc}>{opt.desc}</Text>
                    </View>
                    {isActive && (
                      <Ionicons name="checkmark" size={20} color={Colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <Text style={styles.batteryHint}>
            GPS tracking increases battery usage.
          </Text>
        </>
      )}

      {!settings.paceTrackingEnabled && (
        <View style={styles.infoBox}>
          <Ionicons name="information-circle-outline" size={18} color={Colors.accent} />
          <Text style={styles.infoText}>
            GPS is off. Turn on tracking to record pace, distance and route for your runs.
          </Text>
        </View>
      )}

      {/* Audio guidance link */}
      <TouchableOpacity
        style={styles.linkRow}
        onPress={() => {
          hapticTap();
          router.push(settingsHref(segments, '/settings/audio') as any);
        }}
        activeOpacity={0.7}
        accessibilityRole="link"
      >
        <Ionicons name="volume-high-outline" size={18} color={Colors.accent} />
        <Text style={styles.linkText}>Audio Guidance</Text>
        <Ionicons name="chevron-forward" size={16} color={Colors.accent} />
      </TouchableOpacity>

      {/* Internal-only: distance algorithm selection */}
      {isInternalBuild && settings.paceTrackingEnabled && (
        <View style={styles.devSection}>
          <Text style={styles.devSectionTitle}>Distance algorithm (dev)</Text>
          <Text style={styles.devSectionSub}>
            Controls which odometer drives cumulative distance. Does not affect
            live pace display, which always uses Doppler speed.
          </Text>
          {ALGORITHM_OPTIONS.map((opt) => {
            const isActive = settings.distanceAlgorithm === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                style={[styles.radioOption, isActive && styles.devRadioActive]}
                onPress={() => {
                  hapticTap();
                  update({ distanceAlgorithm: opt.value });
                }}
                activeOpacity={0.7}
                accessibilityRole="radio"
                accessibilityState={{ checked: isActive }}
              >
                <View style={styles.radioHeader}>
                  <View style={[styles.radio, isActive && styles.devDotBorder]}>
                    {isActive && <View style={styles.devDot} />}
                  </View>
                  <Text style={[styles.radioLabel, isActive && styles.devLabelActive]}>
                    {opt.label}
                  </Text>
                </View>
                <Text style={styles.radioDesc}>{opt.desc}</Text>
              </TouchableOpacity>
            );
          })}
          {settings.distanceAlgorithm !== 'speed' && (
            <View style={[styles.infoBox, { marginTop: Spacing.sm }]}>
              <Ionicons name="warning-outline" size={16} color={Colors.warning} />
              <Text style={styles.infoText}>
                Non-default algorithm active. Production distance calculations will differ from normal behavior.
              </Text>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  sectionTitle: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: Spacing.sm,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs,
  },
  settingBody: { flex: 1 },
  settingLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  settingHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
    lineHeight: 18,
  },
  dropdownValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.background,
    paddingVertical: 6,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  dropdownValueText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },
  optionsList: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.surfaceLight,
  },
  optionRowActive: {
    backgroundColor: Colors.primary + '10',
  },
  optionContent: { flex: 1 },
  optionLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  optionLabelActive: {
    color: Colors.primary,
  },
  optionDesc: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
  batteryHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    lineHeight: 18,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.accent + '12',
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.md,
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.accent + '33',
  },
  infoText: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  linkText: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.accent,
  },
  devSection: {
    marginTop: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
    paddingTop: Spacing.md,
  },
  devSectionTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: '#FF6B35',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: Spacing.xs,
  },
  devSectionSub: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginBottom: Spacing.sm,
    lineHeight: 18,
  },
  radioOption: {
    backgroundColor: Colors.background,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.sm,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
  },
  radioHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: 4,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.textMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioLabel: {
    flexShrink: 1,
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  radioDesc: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginLeft: 28,
  },
  devRadioActive: {
    borderColor: '#FF6B35',
    backgroundColor: '#FF6B35' + '12',
  },
  devDotBorder: {
    borderColor: '#FF6B35',
  },
  devDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FF6B35',
  },
  devLabelActive: {
    color: '#FF6B35',
  },
});
