/**
 * Indoor Bike configuration screen.
 *
 * Lets the user pick a duration, set an optional HR target, review
 * audio guidance settings, and start a stationary cycling workout.
 * GPS is never activated. Cycling preferences are persisted independently
 * from running preferences.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../src/constants/theme';
import { hapticTap } from '../../src/audio/haptics';
import { track } from '../../src/analytics/track';
import { setTempWorkout } from '../../src/workout/tempWorkoutCache';
import {
  indoorBikeWorkout,
  loadIndoorBikeConfig,
  saveIndoorBikeConfig,
  validateIndoorBikeConfig,
  resolveCyclingSettings,
  type IndoorBikeDuration,
  type IndoorBikeConfig,
} from '../../src/workout/quickStartDefaults';
import { loadSettings } from '../../src/workout/workoutStorage';
import type { AppSettings, AudioCueMode } from '../../src/workout/workoutTypes';
import { DEFAULT_SETTINGS } from '../../src/workout/workoutTypes';
import { PreRunHeartRateCard } from '../../src/components/PreRunHeartRateCard';

const DURATION_OPTIONS: { value: IndoorBikeDuration; label: string }[] = [
  { value: 'open', label: 'Open-ended' },
  { value: 20, label: '20 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '60 min' },
  { value: 'custom', label: 'Custom' },
];

/** undefined = no target, number = preset, 'custom' = custom input */
type HrTargetSelection = undefined | number | 'custom';

const HR_TARGET_OPTIONS: { value: HrTargetSelection; label: string }[] = [
  { value: undefined, label: 'None' },
  { value: 120, label: '120 bpm' },
  { value: 130, label: '130 bpm' },
  { value: 140, label: '140 bpm' },
  { value: 150, label: '150 bpm' },
  { value: 160, label: '160 bpm' },
  { value: 'custom', label: 'Custom' },
];

function audioCueModeLabel(mode: AudioCueMode): string {
  switch (mode) {
    case 'silent': return 'Off';
    case 'beeps': return 'Beeps only';
    case 'voice': return 'Voice only';
    case 'both': return 'Voice and beeps';
  }
}

function timeCalloutLabel(step: number): string {
  if (step >= 60) return `Every ${step / 60} min`;
  return `Every ${step} sec`;
}

export default function IndoorBikeScreen() {
  const router = useRouter();
  const [config, setConfig] = useState<IndoorBikeConfig>({ duration: 'open' });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [starting, setStarting] = useState(false);
  const [customDurationText, setCustomDurationText] = useState('');
  const [customHrText, setCustomHrText] = useState('');
  const [hrSelection, setHrSelection] = useState<HrTargetSelection>(undefined);
  const durationInputRef = useRef<TextInput>(null);
  const hrInputRef = useRef<TextInput>(null);

  useEffect(() => {
    Promise.all([loadIndoorBikeConfig(), loadSettings()])
      .then(([c, s]) => {
        setConfig(c);
        // Resolve effective cycling settings for the audio summary
        setSettings(resolveCyclingSettings(s, c));
        // Restore custom UI state from persisted config
        if (c.duration === 'custom' && c.customMinutes) {
          setCustomDurationText(String(c.customMinutes));
        }
        if (c.targetHeartRate != null) {
          // Check if the target matches a preset
          const isPreset = HR_TARGET_OPTIONS.some(
            (o) => typeof o.value === 'number' && o.value === c.targetHeartRate,
          );
          if (isPreset) {
            setHrSelection(c.targetHeartRate);
          } else {
            setHrSelection('custom');
            setCustomHrText(String(c.targetHeartRate));
          }
        }
      })
      .catch(() => {
        // Defaults are already set via useState — just allow the user to proceed
      })
      .finally(() => setLoaded(true));
  }, []);

  const handleDuration = useCallback((value: IndoorBikeDuration) => {
    hapticTap();
    setConfig((prev) => {
      if (value === 'custom') {
        // Sync the visible text with any previously stored custom value
        setCustomDurationText(
          prev.customMinutes != null && prev.customMinutes > 0
            ? String(prev.customMinutes)
            : '',
        );
      }
      return { ...prev, duration: value };
    });
    if (value === 'custom') {
      setTimeout(() => durationInputRef.current?.focus(), 100);
    }
  }, []);

  const handleCustomDuration = useCallback((text: string) => {
    const digits = text.replace(/[^0-9]/g, '');
    setCustomDurationText(digits);
    const mins = parseInt(digits, 10);
    if (mins > 0 && mins <= 600) {
      setConfig((prev) => ({ ...prev, customMinutes: mins }));
    } else {
      // Clear so validation catches it
      setConfig((prev) => ({ ...prev, customMinutes: undefined }));
    }
  }, []);

  const handleHrTarget = useCallback((value: HrTargetSelection) => {
    hapticTap();
    setHrSelection(value);
    if (value === 'custom') {
      // Restore previous custom value into targetHeartRate for the UI,
      // but only if it was valid — otherwise leave undefined so validation fires.
      setConfig((prev) => {
        const restored = prev.customHeartRate;
        const isValid = restored != null && restored >= 60 && restored <= 220;
        // Sync the visible text with the restored value
        setCustomHrText(isValid ? String(restored) : '');
        return { ...prev, targetHeartRate: isValid ? restored : undefined };
      });
      setTimeout(() => hrInputRef.current?.focus(), 100);
    } else if (value === undefined) {
      // "None" — clear targetHeartRate entirely
      setConfig((prev) => ({ ...prev, targetHeartRate: undefined }));
    } else {
      // Preset number
      setConfig((prev) => ({ ...prev, targetHeartRate: value }));
    }
  }, []);

  const handleCustomHr = useCallback((text: string) => {
    const digits = text.replace(/[^0-9]/g, '');
    setCustomHrText(digits);
    const bpm = parseInt(digits, 10);
    if (bpm >= 60 && bpm <= 220) {
      setConfig((prev) => ({ ...prev, targetHeartRate: bpm, customHeartRate: bpm }));
    } else {
      // Clear targetHeartRate so validation catches it; keep customHeartRate for memory
      setConfig((prev) => ({ ...prev, targetHeartRate: undefined }));
    }
  }, []);

  /** Validation state — recomputed on every config/selection change. */
  const validation = useMemo(
    () => validateIndoorBikeConfig(config, hrSelection === 'custom'),
    [config, hrSelection],
  );

  const canStart = loaded && validation.valid && !starting;

  /** Summary of which audio cues will be active during the ride. */
  const audioSummary = useMemo(() => {
    const parts: string[] = [];
    if (settings.audioCueMode === 'silent') return 'Audio cues are off.';
    parts.push(audioCueModeLabel(settings.audioCueMode));
    if (settings.timeCalloutEnabled) {
      parts.push(`Time: ${timeCalloutLabel(settings.timeCalloutStep)}`);
    }
    if (settings.hrMode === 'announce') {
      parts.push('HR announcements on');
    }
    return parts.join(' · ');
  }, [settings.audioCueMode, settings.timeCalloutEnabled, settings.timeCalloutStep, settings.hrMode]);

  const handleStart = useCallback(async () => {
    if (!canStart) return;
    setStarting(true);
    try {
      hapticTap();
      await saveIndoorBikeConfig(config);

      const draft = indoorBikeWorkout(config);
      setTempWorkout(draft, { source: 'quick_start' });

      track('indoor_bike_start_tapped', {
        duration: config.duration,
        hr_record_enabled: settings.hrRecordEnabled,
        hr_target: config.targetHeartRate ?? null,
      });

      router.push(`/workout/run/${draft.id}?autoStart=1` as any);
    } catch {
      // Allow retry on failure
      setStarting(false);
    }
  }, [canStart, config, settings, router]);

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Indoor bike',
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: Colors.background },
          headerTintColor: Colors.textPrimary,
        }}
      />
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <Ionicons name="bicycle-outline" size={32} color={Colors.accent} />
            <Text style={styles.title}>Indoor bike</Text>
            <Text style={styles.subtitle}>
              Record a stationary cycling workout.
            </Text>
          </View>

          {/* Duration */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Duration</Text>
            <View style={styles.chipRow}>
              {DURATION_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={String(opt.value)}
                  style={[
                    styles.chip,
                    config.duration === opt.value && styles.chipActive,
                  ]}
                  onPress={() => handleDuration(opt.value)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: config.duration === opt.value }}
                >
                  <Text
                    style={[
                      styles.chipLabel,
                      config.duration === opt.value && styles.chipLabelActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {config.duration === 'custom' && (
              <>
                <View style={styles.customInputRow}>
                  <TextInput
                    ref={durationInputRef}
                    style={[styles.customInput, validation.durationError && styles.customInputError]}
                    value={customDurationText}
                    onChangeText={handleCustomDuration}
                    keyboardType="number-pad"
                    placeholder="e.g. 35"
                    placeholderTextColor={Colors.textMuted}
                    maxLength={3}
                    returnKeyType="done"
                  />
                  <Text style={styles.customInputUnit}>minutes</Text>
                </View>
                {validation.durationError && (
                  <Text style={styles.validationError}>{validation.durationError}</Text>
                )}
              </>
            )}
          </View>

          {/* Heart rate target */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Heart rate ceiling</Text>
            <Text style={styles.sectionHint}>
              {settings.hrAlertEnabled && settings.audioCueMode !== 'silent'
                ? 'Get an alert when your heart rate stays above this limit.'
                : 'Recorded in your workout summary and splits.'}
            </Text>
            <View style={styles.chipRow}>
              {HR_TARGET_OPTIONS.map((opt) => {
                const active = opt.value === hrSelection;
                return (
                  <TouchableOpacity
                    key={String(opt.value ?? 'none')}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => handleHrTarget(opt.value)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {hrSelection === 'custom' && (
              <>
                <View style={styles.customInputRow}>
                  <TextInput
                    ref={hrInputRef}
                    style={[styles.customInput, validation.hrError && styles.customInputError]}
                    value={customHrText}
                    onChangeText={handleCustomHr}
                    keyboardType="number-pad"
                    placeholder="e.g. 145"
                    placeholderTextColor={Colors.textMuted}
                    maxLength={3}
                    returnKeyType="done"
                  />
                  <Text style={styles.customInputUnit}>bpm</Text>
                </View>
                {validation.hrError && (
                  <Text style={styles.validationError}>{validation.hrError}</Text>
                )}
              </>
            )}
          </View>

          {/* Heart rate monitor */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Heart rate monitor</Text>
            <PreRunHeartRateCard />
          </View>

          {/* Audio guidance summary */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Audio guidance</Text>
            <View style={styles.audioSummary}>
              <Ionicons
                name={settings.audioCueMode === 'silent' ? 'volume-mute-outline' : 'volume-high-outline'}
                size={16}
                color={Colors.textSecondary}
              />
              <Text style={styles.audioSummaryText}>{audioSummary}</Text>
            </View>
            <Text style={styles.sectionHint}>
              Pace and distance cues are disabled for indoor rides. Adjust
              other audio settings during the ride via the gear icon.
            </Text>
          </View>

          {/* GPS note */}
          <View style={styles.gpsNote}>
            <Ionicons name="navigate-outline" size={14} color={Colors.textMuted} />
            <Text style={styles.gpsNoteText}>
              GPS is automatically disabled for this workout.
            </Text>
          </View>
        </ScrollView>

        {/* Start button */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.startBtn, !canStart && styles.startBtnDisabled]}
            onPress={handleStart}
            activeOpacity={canStart ? 0.8 : 1}
            disabled={!canStart}
            accessibilityRole="button"
            accessibilityLabel="Start ride"
          >
            <Ionicons name="play" size={20} color={canStart ? Colors.black : Colors.textMuted} />
            <Text style={[styles.startBtnText, !canStart && styles.startBtnTextDisabled]}>
              Start ride
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
          >
            <Text style={styles.backBtnText}>Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  header: {
    alignItems: 'center',
    marginBottom: Spacing.xl,
    gap: Spacing.sm,
  },
  title: {
    fontSize: FontSize.xxl,
    fontWeight: '900',
    color: Colors.textPrimary,
  },
  subtitle: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  section: {
    marginBottom: Spacing.lg,
  },
  sectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  chip: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.surface,
  },
  chipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '18',
  },
  chipLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  chipLabelActive: {
    color: Colors.primary,
  },
  sectionHint: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginBottom: Spacing.sm,
  },
  customInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  customInput: {
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    minWidth: 80,
    textAlign: 'center',
  },
  customInputUnit: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  customInputError: {
    borderColor: Colors.danger,
  },
  validationError: {
    fontSize: FontSize.xs,
    color: Colors.danger,
    marginTop: 4,
  },
  audioSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    marginBottom: Spacing.xs,
  },
  audioSummaryText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    flex: 1,
  },
  gpsNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  gpsNoteText: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    flex: 1,
  },
  footer: {
    alignItems: 'center',
    padding: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.surfaceLight,
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.xxl,
    borderRadius: BorderRadius.xl,
    width: '100%',
    marginBottom: Spacing.md,
  },
  startBtnDisabled: {
    backgroundColor: Colors.surfaceLight,
  },
  startBtnText: {
    color: Colors.black,
    fontSize: FontSize.xl,
    fontWeight: '900',
    letterSpacing: 1,
  },
  startBtnTextDisabled: {
    color: Colors.textMuted,
  },
  backBtn: {
    padding: Spacing.md,
  },
  backBtnText: {
    color: Colors.textMuted,
    fontSize: FontSize.md,
  },
});
