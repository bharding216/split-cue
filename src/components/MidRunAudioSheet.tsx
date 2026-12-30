/**
 * MidRunAudioSheet — bottom sheet for audio mute and per-category
 * audio controls during an active workout.
 *
 * Designed for one-handed use mid-run: large touch targets, minimal
 * scrolling, most common actions (mute/unmute) at the top.
 *
 * Changes apply instantly to the current workout only.
 */

import React, { useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Switch,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import { hapticTap } from '../audio/haptics';
import type { AudioMuteOverride, MuteDuration, AppSettings } from '../workout/workoutTypes';
import { useLargeText } from '../hooks/useLargeText';

// ── Mute duration options ────────────────────────────────────────────

const MUTE_OPTIONS: { duration: MuteDuration; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { duration: { type: 'minutes', minutes: 5 }, label: '5 minutes', icon: 'time-outline' },
  { duration: { type: 'minutes', minutes: 10 }, label: '10 minutes', icon: 'time-outline' },
  { duration: { type: 'next_segment' }, label: 'Until next segment', icon: 'play-skip-forward-outline' },
  { duration: { type: 'remainder' }, label: 'Rest of workout', icon: 'flag-outline' },
];

interface MidRunAudioSheetProps {
  visible: boolean;
  onClose: () => void;
  audioMute: AudioMuteOverride;
  onMute: (duration: MuteDuration) => void;
  onUnmute: () => void;
  onToggleCategory: (category: keyof AudioMuteOverride['categoryMutes'], muted: boolean) => void;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
}

export function MidRunAudioSheet({
  visible,
  onClose,
  audioMute,
  onMute,
  onUnmute,
  onToggleCategory,
  settings,
  onUpdateSettings,
}: MidRunAudioSheetProps) {
  const large = useLargeText();

  const handleMute = useCallback((duration: MuteDuration) => {
    hapticTap();
    onMute(duration);
    onClose();
  }, [onMute, onClose]);

  const handleUnmute = useCallback(() => {
    hapticTap();
    onUnmute();
  }, [onUnmute]);

  const muteLabel = (() => {
    if (!audioMute.allMuted) return null;
    const d = audioMute.muteDuration;
    if (!d) return 'Muted';
    if (d.type === 'minutes') {
      if (audioMute.expiresAt) {
        const remaining = Math.max(0, Math.ceil((audioMute.expiresAt - Date.now()) / 60000));
        return `Muted · ${remaining} min remaining`;
      }
      return `Muted for ${d.minutes} min`;
    }
    if (d.type === 'next_segment') return 'Muted until next segment';
    return 'Muted for remainder';
  })();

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
              Audio
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close audio settings"
            >
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {/* ── Global mute banner ── */}
            {audioMute.allMuted && (
              <View style={styles.muteBanner}>
                <View style={styles.muteBannerInfo}>
                  <Ionicons name="volume-mute" size={20} color={Colors.warning} />
                  <Text style={styles.muteBannerText}>{muteLabel}</Text>
                </View>
                <TouchableOpacity
                  style={styles.unmuteBtn}
                  onPress={handleUnmute}
                  activeOpacity={0.7}
                >
                  <Text style={styles.unmuteBtnText}>Unmute</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Mute for duration ── */}
            {!audioMute.allMuted && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Temporarily silence alerts</Text>
                <Text style={styles.sectionHint}>
                  Mute all audio cues for a set period. Haptic feedback continues.
                </Text>
                <View style={styles.muteGrid}>
                  {MUTE_OPTIONS.map(({ duration, label, icon }) => (
                    <TouchableOpacity
                      key={label}
                      style={styles.muteOption}
                      onPress={() => handleMute(duration)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name={icon} size={20} color={Colors.textSecondary} />
                      <Text style={styles.muteOptionText}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {/* ── Individual audio categories ── */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Alert categories</Text>
              <Text style={styles.sectionHint}>
                Silence specific alerts while keeping others active.
              </Text>

              <CategoryToggle
                label="Heart rate alerts"
                icon="heart-outline"
                iconColor={Colors.danger}
                muted={!!audioMute.categoryMutes.heartRateAlerts}
                onToggle={(v) => {
                  hapticTap();
                  onToggleCategory('heartRateAlerts', v);
                }}
              />

              <CategoryToggle
                label="Pace alerts"
                icon="speedometer-outline"
                iconColor={Colors.accent}
                muted={!!audioMute.categoryMutes.paceAlerts}
                onToggle={(v) => {
                  hapticTap();
                  onToggleCategory('paceAlerts', v);
                }}
              />

              <CategoryToggle
                label="Segment announcements"
                icon="megaphone-outline"
                iconColor={Colors.primary}
                muted={!!audioMute.categoryMutes.segmentAnnouncements}
                onToggle={(v) => {
                  hapticTap();
                  onToggleCategory('segmentAnnouncements', v);
                }}
              />

              <CategoryToggle
                label="Countdown warnings"
                icon="timer-outline"
                iconColor={Colors.warning}
                muted={!!audioMute.categoryMutes.countdowns}
                onToggle={(v) => {
                  hapticTap();
                  onToggleCategory('countdowns', v);
                }}
              />

              <CategoryToggle
                label="Time updates"
                icon="time-outline"
                iconColor={Colors.textSecondary}
                muted={!!audioMute.categoryMutes.timeUpdates}
                onToggle={(v) => {
                  hapticTap();
                  onToggleCategory('timeUpdates', v);
                }}
              />

              <CategoryToggle
                label="Distance updates"
                icon="navigate-outline"
                iconColor={Colors.textSecondary}
                muted={!!audioMute.categoryMutes.distanceUpdates}
                onToggle={(v) => {
                  hapticTap();
                  onToggleCategory('distanceUpdates', v);
                }}
              />
            </View>

            {/* ── Quick audio mode toggle ── */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Audio mode</Text>
              <View style={styles.audioModeRow}>
                {(['voice', 'beeps', 'both', 'silent'] as const).map((mode) => {
                  const active = settings.audioCueMode === mode;
                  const labels: Record<string, string> = {
                    voice: 'Voice',
                    beeps: 'Beeps',
                    both: 'Both',
                    silent: 'Silent',
                  };
                  return (
                    <TouchableOpacity
                      key={mode}
                      style={[styles.audioModeChip, active && styles.audioModeChipActive]}
                      onPress={() => {
                        hapticTap();
                        onUpdateSettings({ audioCueMode: mode });
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.audioModeText, active && styles.audioModeTextActive]}>
                        {labels[mode]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* ── Heart rate settings ── */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Heart rate</Text>

              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleLabel}>Periodic announcements</Text>
                </View>
                <Switch
                  value={settings.hrAnnounceEnabled}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdateSettings({ hrAnnounceEnabled: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleLabel}>Threshold alerts</Text>
                </View>
                <Switch
                  value={settings.hrAlertEnabled}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdateSettings({ hrAlertEnabled: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
            </View>
          </ScrollView>
        </SheetContainer>
      </View>
    </Modal>
  );
}

function CategoryToggle({
  label,
  icon,
  iconColor,
  muted,
  onToggle,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  muted: boolean;
  onToggle: (muted: boolean) => void;
}) {
  return (
    <View style={styles.categoryRow}>
      <View style={styles.categoryInfo}>
        <Ionicons name={icon} size={18} color={muted ? Colors.textMuted : iconColor} />
        <Text style={[styles.categoryLabel, muted && styles.categoryLabelMuted]}>
          {label}
        </Text>
      </View>
      <Switch
        value={!muted}
        onValueChange={(v) => onToggle(!v)}
        trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
        thumbColor={Colors.white}
      />
    </View>
  );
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
    maxHeight: '75%',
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
  scrollView: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.lg,
  },
  muteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.warning + '18',
    borderWidth: 1,
    borderColor: Colors.warning + '40',
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
  },
  muteBannerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  muteBannerText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.warning,
    flex: 1,
  },
  unmuteBtn: {
    backgroundColor: Colors.warning + '30',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    minHeight: 44,
    justifyContent: 'center',
  },
  unmuteBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '800',
    color: Colors.warning,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  sectionHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    lineHeight: 18,
  },
  muteGrid: {
    gap: Spacing.sm,
  },
  muteOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    minHeight: 52,
  },
  muteOptionText: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    minHeight: 52,
  },
  categoryInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  categoryLabel: {
    fontSize: FontSize.md,
    fontWeight: '500',
    color: Colors.textPrimary,
  },
  categoryLabelMuted: {
    color: Colors.textMuted,
  },
  audioModeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  audioModeChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    minHeight: 44,
    justifyContent: 'center',
  },
  audioModeChipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '18',
  },
  audioModeText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  audioModeTextActive: {
    color: Colors.primary,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    minHeight: 52,
  },
  toggleLabel: {
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.md,
  },
});
