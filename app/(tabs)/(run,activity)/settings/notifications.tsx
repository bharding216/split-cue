/**
 * Notifications settings — workout and feature-update notification preferences.
 */

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Switch,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../../src/constants/theme';
import { hapticTap } from '../../../../src/audio/haptics';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushToggleState,
} from '../../../../src/notifications/pushRegistration';
import { loadSettings, saveSettings } from '../../../../src/workout/workoutStorage';

export default function NotificationsScreen() {
  // ── Push (feature updates) ──
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushDenied, setPushDenied] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  // ── Workout complete ──
  const [workoutCompleteEnabled, setWorkoutCompleteEnabled] = useState(true);
  const [osDenied, setOsDenied] = useState(false);

  const refresh = useCallback(() => {
    getPushToggleState().then((state) => {
      setPushEnabled(state.enabled);
      setPushDenied(state.osDenied);
      setOsDenied(state.osDenied);
    });
    loadSettings().then((s) => {
      setWorkoutCompleteEnabled(s.workoutCompleteNotification);
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // ── Workout complete toggle ──
  const handleWorkoutCompleteToggle = async (on: boolean) => {
    hapticTap();
    setWorkoutCompleteEnabled(on);
    const settings = await loadSettings();

    if (on && Platform.OS !== 'web') {
      let perms = await Notifications.getPermissionsAsync();
      const isGranted =
        Platform.OS === 'ios'
          ? (perms.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED ||
             perms.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL)
          : perms.granted;

      if (!isGranted) {
        const isDenied =
          Platform.OS === 'ios'
            ? perms.ios?.status === Notifications.IosAuthorizationStatus.DENIED
            : perms.status === 'denied';

        if (isDenied) {
          Alert.alert(
            'Notifications are off',
            'Enable notifications for SplitCue in system settings.',
            [
              { text: 'Not now', style: 'cancel' },
              { text: 'Open settings', onPress: () => Linking.openSettings() },
            ],
          );
          await saveSettings({ ...settings, workoutCompleteNotification: true });
          return;
        }

        perms = await Notifications.requestPermissionsAsync({
          ios: { allowAlert: true, allowBadge: false, allowSound: true },
        });
        const nowGranted =
          Platform.OS === 'ios'
            ? (perms.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED ||
               perms.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL)
            : perms.granted;
        if (!nowGranted) {
          setOsDenied(true);
          await saveSettings({ ...settings, workoutCompleteNotification: true });
          return;
        }
      }
    }

    await saveSettings({ ...settings, workoutCompleteNotification: on });
  };

  // ── Push toggle ──
  const handlePushToggle = async (on: boolean) => {
    if (pushBusy) return;
    hapticTap();
    setPushEnabled(on);
    setPushBusy(true);
    try {
      if (on) {
        const result = await enablePushNotifications();
        if (!result.ok && result.osDenied) {
          Alert.alert(
            'Notifications are off',
            'Enable notifications for SplitCue in system settings to hear about new features.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open settings', onPress: () => Linking.openSettings() },
            ],
          );
        } else if (!result.ok && result.error) {
          Alert.alert('Notifications', result.error);
        }
      } else {
        await disablePushNotifications();
      }
      refresh();
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Workout</Text>
      <Text style={styles.sectionSub}>
        Get a notification when a workout finishes while your phone is locked or
        SplitCue is in the background.
      </Text>
      <View style={styles.settingRow}>
        <View style={styles.settingBody}>
          <Text style={styles.settingLabel}>Workout complete</Text>
        </View>
        <Switch
          value={workoutCompleteEnabled}
          onValueChange={handleWorkoutCompleteToggle}
          trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
          thumbColor={Colors.white}
          accessibilityLabel="Workout complete notification"
        />
      </View>
      {osDenied && workoutCompleteEnabled && (
        <TouchableOpacity
          onPress={() => Linking.openSettings()}
          activeOpacity={0.7}
          style={styles.settingsLink}
        >
          <Text style={styles.settingsLinkText}>
            Notifications are off. Workout complete alerts won&apos;t appear until you turn them on in Settings.
          </Text>
        </TouchableOpacity>
      )}

      <Text style={[styles.sectionTitle, { marginTop: Spacing.xxl }]}>Feature updates</Text>
      <Text style={styles.sectionSub}>
        Get a notification when we ship something new.
      </Text>
      <View style={styles.settingRow}>
        <View style={styles.settingBody}>
          <Text style={styles.settingLabel}>New feature updates</Text>
        </View>
        <Switch
          value={pushEnabled}
          disabled={pushBusy}
          onValueChange={handlePushToggle}
          trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
          thumbColor={Colors.white}
          accessibilityLabel="New feature updates"
        />
      </View>
      {pushDenied && !pushEnabled && (
        <TouchableOpacity
          onPress={() => Linking.openSettings()}
          activeOpacity={0.7}
          style={styles.settingsLink}
        >
          <Text style={styles.settingsLinkText}>Open system settings</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginTop: Spacing.lg,
    marginBottom: Spacing.xs,
  },
  sectionSub: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginBottom: Spacing.sm,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.sm,
  },
  settingBody: { flex: 1, marginRight: Spacing.md },
  settingLabel: {
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  settingsLink: {
    marginTop: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  settingsLinkText: {
    fontSize: FontSize.sm,
    color: Colors.accent,
    fontWeight: '600',
  },
});
