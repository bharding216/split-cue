/**
 * Indoor Bike configuration screen.
 *
 * Lets the user pick a duration and start a stationary cycling workout.
 * GPS is never activated. Heart rate and audio guidance settings are
 * inherited from global preferences, with GPS-dependent options hidden.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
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
  type IndoorBikeDuration,
  type IndoorBikeConfig,
} from '../../src/workout/quickStartDefaults';
import { loadSettings } from '../../src/workout/workoutStorage';
import type { AppSettings } from '../../src/workout/workoutTypes';
import { DEFAULT_SETTINGS } from '../../src/workout/workoutTypes';
import { PreRunHeartRateCard } from '../../src/components/PreRunHeartRateCard';

const DURATION_OPTIONS: { value: IndoorBikeDuration; label: string }[] = [
  { value: 'open', label: 'Open-ended' },
  { value: 20, label: '20 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '60 min' },
];

export default function IndoorBikeScreen() {
  const router = useRouter();
  const [config, setConfig] = useState<IndoorBikeConfig>({ duration: 'open' });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    Promise.all([loadIndoorBikeConfig(), loadSettings()]).then(([c, s]) => {
      setConfig(c);
      setSettings(s);
      setLoaded(true);
    });
  }, []);

  const handleDuration = useCallback((value: IndoorBikeDuration) => {
    hapticTap();
    setConfig((prev) => ({ ...prev, duration: value }));
  }, []);

  const handleStart = useCallback(async () => {
    hapticTap();
    // Persist preferences for next time
    await saveIndoorBikeConfig(config);

    const draft = indoorBikeWorkout(config);
    setTempWorkout(draft, { source: 'quick_start' });

    track('indoor_bike_started', {
      duration: config.duration,
      hr_record_enabled: settings.hrRecordEnabled,
    });

    router.push(`/workout/run/${draft.id}?autoStart=1` as any);
  }, [config, settings, router]);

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
          </View>

          {/* Heart rate monitor */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Heart rate monitor</Text>
            <PreRunHeartRateCard />
          </View>

          {/* GPS note */}
          <View style={styles.gpsNote}>
            <Ionicons name="navigate-off-outline" size={14} color={Colors.textMuted} />
            <Text style={styles.gpsNoteText}>
              GPS is automatically disabled for this workout.
            </Text>
          </View>
        </ScrollView>

        {/* Start button */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.startBtn}
            onPress={handleStart}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Start ride"
          >
            <Ionicons name="play" size={20} color={Colors.black} />
            <Text style={styles.startBtnText}>Start ride</Text>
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
  startBtnText: {
    color: Colors.black,
    fontSize: FontSize.xl,
    fontWeight: '900',
    letterSpacing: 1,
  },
  backBtn: {
    padding: Spacing.md,
  },
  backBtnText: {
    color: Colors.textMuted,
    fontSize: FontSize.md,
  },
});
