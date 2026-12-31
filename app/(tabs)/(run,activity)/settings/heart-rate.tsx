/**
 * Heart Rate settings — device management, tracking preferences, and training zones.
 *
 * Organized into three sections:
 *   1. Device — consolidated monitor card with connection state and pairing
 *   2. Tracking — record and sync toggles with short descriptions
 *   3. Training Zones — zone editor link with colored preview, announcements, and connection help
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Linking,
  Switch,
  Alert,
} from 'react-native';
import { useFocusEffect, useRouter, useSegments } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../../src/constants/theme';
import { hapticTap } from '../../../../src/audio/haptics';
import { track } from '../../../../src/analytics/track';
import { AppSettings, DEFAULT_SETTINGS } from '../../../../src/workout/workoutTypes';
import { loadSettings, saveSettings } from '../../../../src/workout/workoutStorage';
import {
  requestBluetoothAccess,
  retryHeartRateConnection,
  scanForHeartRateMonitors,
  setPairedHrDevice,
  type BluetoothStatus,
} from '../../../../src/heartRate/hrMonitor';
import {
  NOT_FOUND_TIPS,
  NOT_FOUND_TIPS_BY_KIND,
  NO_READINGS_TIP,
  type DeviceGuide,
} from '../../../../src/heartRate/deviceGuides';
import { openHeartRateHelp } from '../../../../src/heartRate/openHeartRateHelp';
import type { DiscoveredHrDevice } from '../../../../src/heartRate/hrTypes';
import { useHeartRateMonitor } from '../../../../src/hooks/useHeartRateMonitor';
import { hrConnectionLabel } from '../../../../src/components/HeartRateBadge';
import { trackHr } from '../../../../src/analytics/hrEvents';
import { useAuth } from '../../../../src/contexts/AuthContext';
import {
  PRIVACY_POLICY_URL,
  revokeHrCloudConsent,
  setHrCloudConsent,
  useHrCloudConsent,
} from '../../../../src/heartRate/hrConsent';
import { syncAll } from '../../../../src/sync/cloudSync';
import { settingsHref } from '../../../../src/navigation/settingsRoutes';
import { useDeviceCapabilities } from '../../../../src/hooks/useDeviceCapabilities';
import { SettingsCapabilityHint } from '../../../../src/components/SettingsCapabilityHint';
import { resolveReadinessAction } from '../../../../src/readiness/resolveReadinessAction';
import {
  ZONE_META,
  zoneColor,
  loadZoneConfig,
  type HeartRateZoneConfig,
  DEFAULT_ZONE_CONFIG,
} from '../../../../src/heartRate/hrZones';

const SCAN_DURATION_MS = 15_000;

const ACCESS_MESSAGES: Record<Exclude<BluetoothStatus, 'ready'>, string> = {
  off: 'Bluetooth is off. Turn it on to find your heart rate monitor.',
  unauthorized: 'SplitCue needs Bluetooth access to connect to your heart rate monitor.',
  unsupported: 'Bluetooth isn\u2019t available on this device.',
};

export default function HeartRateSettingsScreen() {
  const router = useRouter();
  const segments = useSegments();
  const { device, connection, bpm, noReadings } = useHeartRateMonitor();
  const { capabilities, refresh: refreshCapabilities } = useDeviceCapabilities({ connectHeartRate: true });
  const { user } = useAuth();
  const consent = useHrCloudConsent();
  const [hrSettings, setHrSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [zoneConfig, setZoneConfig] = useState<HeartRateZoneConfig>(DEFAULT_ZONE_CONFIG);

  useFocusEffect(
    useCallback(() => {
      loadSettings().then(setHrSettings);
      loadZoneConfig().then(setZoneConfig);
    }, []),
  );

  const updateSettings = async (partial: Partial<AppSettings>) => {
    const next = { ...hrSettings, ...partial };
    setHrSettings(next);
    await saveSettings(next);
  };

  const toggleRecord = (on: boolean) => {
    hapticTap();
    updateSettings({ hrRecordEnabled: on });
  };

  // ── Scanning state ──

  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState<DiscoveredHrDevice[]>([]);
  const [accessIssue, setAccessIssue] = useState<Exclude<BluetoothStatus, 'ready'> | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanEmpty, setScanEmpty] = useState(false);
  const [guide] = useState<DeviceGuide | null>(null);
  const stopScanRef = useRef<(() => void) | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanStartedAtRef = useRef(0);
  const foundCountRef = useRef(0);
  const guideRef = useRef<DeviceGuide | null>(null);
  guideRef.current = guide;

  const stopScan = useCallback(() => {
    stopScanRef.current?.();
    stopScanRef.current = null;
    if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
    scanTimerRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stopScan, [stopScan]);

  const finishScan = useCallback(
    (endedBy: 'timeout' | 'user') => {
      if (!stopScanRef.current) return;
      stopScan();
      if (foundCountRef.current > 0) return;
      setScanEmpty(true);
      track('hr_scan_empty', {
        ended_by: endedBy,
        duration_ms: Date.now() - scanStartedAtRef.current,
        guide: guideRef.current?.id ?? null,
      });
    },
    [stopScan],
  );

  const startScan = async () => {
    hapticTap();
    setScanError(null);
    setScanEmpty(false);
    const status = await requestBluetoothAccess();
    if (status !== 'ready') {
      setAccessIssue(status);
      return;
    }
    setAccessIssue(null);
    retryHeartRateConnection();
    setFound([]);
    foundCountRef.current = 0;
    scanStartedAtRef.current = Date.now();
    setScanning(true);
    stopScanRef.current = scanForHeartRateMonitors(
      (d) => {
        foundCountRef.current++;
        setFound((prev) => [...prev, d]);
      },
      (message) => {
        setScanError(message);
        stopScan();
      },
    );
    scanTimerRef.current = setTimeout(() => finishScan('timeout'), SCAN_DURATION_MS);
  };

  const pair = async (d: DiscoveredHrDevice) => {
    hapticTap();
    stopScan();
    await setPairedHrDevice({ id: d.id, name: d.name });
    setFound([]);
    setScanEmpty(false);
    track('hr_device_paired', {
      device_name: d.name,
      replaced_device: !!device,
      guide: guide?.id ?? null,
    });
  };

  const forget = async () => {
    hapticTap();
    await setPairedHrDevice(null);
    track('hr_device_forgotten', {});
  };

  const toggleCloudSaving = (enabled: boolean) => {
    hapticTap();
    if (!user) return;
    if (enabled) {
      setHrCloudConsent(true, 'settings').then(() => syncAll(user.id));
      return;
    }
    const revoke = async (deleteCloudCopies: boolean) => {
      const { error } = await revokeHrCloudConsent(deleteCloudCopies);
      if (error) {
        Alert.alert('Couldn\u2019t delete', 'Your saved heart rate couldn\u2019t be deleted. Please try again.');
      }
    };
    Alert.alert(
      'Stop saving heart rate?',
      'New runs\u2019 heart rate readings will stay on this phone only. You can also delete the readings already saved to your account. Averages and per-interval stats stay with your runs.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Keep saved readings', onPress: () => revoke(false) },
        { text: 'Delete saved readings', style: 'destructive', onPress: () => revoke(true) },
      ],
    );
  };

  const visibleFound = found.filter((d) => d.id !== device?.id);

  // Zone bar data
  const zones = zoneConfig.zones;
  const globalMin = zones[0]?.min ?? 100;
  const globalMax = zones[zones.length - 1]?.max ?? 200;
  const barTotal = globalMax - globalMin;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>

      {/* ═══ DEVICE ═══ */}
      <Text style={styles.sectionTitle}>DEVICE</Text>

      <View style={styles.deviceCard}>
        <View style={styles.deviceIconWrap}>
          <Ionicons
            name="fitness-outline"
            size={22}
            color={device && connection === 'connected' ? Colors.primary : Colors.textMuted}
          />
        </View>
        <View style={styles.deviceBody}>
          <Text style={styles.deviceName} numberOfLines={1}>
            {device ? device.name : 'Heart rate monitor'}
          </Text>
          <Text style={styles.deviceStatus}>
            {device
              ? connection === 'connected'
                ? bpm != null
                  ? `Connected \u00b7 ${bpm} bpm`
                  : 'Connected \u00b7 waiting for heart rate'
                : hrConnectionLabel(connection)
              : '\u25CF Not connected'}
          </Text>
        </View>
        {/* No action on the device card — disconnect is below */}
      </View>

      {device && noReadings && (
        <Text style={styles.hint}>{NO_READINGS_TIP}</Text>
      )}

      {hrSettings.hrRecordEnabled && capabilities.bluetooth.status === 'unauthorized' ? (
        <SettingsCapabilityHint
          kind="unavailable"
          title="Bluetooth access is off"
          description="Heart rate recording stays on. Allow Bluetooth so SplitCue can connect to your monitor."
          actionLabel="Allow Bluetooth"
          onAction={() => {
            resolveReadinessAction('requestBluetooth').then(() => refreshCapabilities()).catch(() => {});
          }}
        />
      ) : null}
      {hrSettings.hrRecordEnabled && capabilities.bluetooth.status === 'off' ? (
        <SettingsCapabilityHint
          kind="limited"
          title="Bluetooth is off"
          description="Turn on Bluetooth to connect your heart rate monitor. Your recording preference stays on."
          actionLabel="Open settings"
          onAction={() => {
            resolveReadinessAction('openAppSettings').then(() => refreshCapabilities()).catch(() => {});
          }}
        />
      ) : null}

      {/* Connect / disconnect / searching button */}
      <TouchableOpacity
        style={[
          styles.connectButton,
          scanning && styles.connectButtonActive,
          device && !scanning && styles.disconnectButton,
        ]}
        onPress={
          scanning
            ? () => finishScan('user')
            : device
              ? forget
              : startScan
        }
        activeOpacity={0.7}
        accessibilityRole="button"
      >
        {scanning ? (
          <ActivityIndicator size="small" color={Colors.primary} />
        ) : (
          <Ionicons
            name={device ? 'close-circle-outline' : 'bluetooth'}
            size={18}
            color={device ? Colors.textSecondary : Colors.primary}
          />
        )}
        <Text style={[styles.connectButtonText, device && !scanning && styles.disconnectButtonText]}>
          {scanning
            ? 'Searching\u2026 tap to stop'
            : device
              ? 'Disconnect'
              : 'Connect monitor'}
        </Text>
      </TouchableOpacity>

      {accessIssue && (
        <View style={styles.issueBox}>
          <Text style={styles.issueText}>{ACCESS_MESSAGES[accessIssue]}</Text>
          {accessIssue === 'unauthorized' && (
            <TouchableOpacity onPress={() => Linking.openSettings()} accessibilityRole="link">
              <Text style={styles.linkText}>Open settings</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      {scanError && (
        <View style={styles.issueBox}>
          <Text style={styles.issueText}>Couldn{'\u2019'}t search for monitors: {scanError}</Text>
        </View>
      )}

      {visibleFound.map((d) => (
        <TouchableOpacity
          key={d.id}
          style={styles.foundRow}
          onPress={() => pair(d)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Connect ${d.name}`}
        >
          <Ionicons name="heart-outline" size={20} color={Colors.textSecondary} />
          <Text style={styles.foundName} numberOfLines={1}>
            {d.name}
          </Text>
          <Text style={styles.pairText}>Connect</Text>
        </TouchableOpacity>
      ))}

      {scanEmpty && !scanning && (
        <View style={styles.issueBox}>
          <Text style={styles.issueTitle}>Didn{'\u2019'}t find your monitor?</Text>
          {(guide ? NOT_FOUND_TIPS_BY_KIND[guide.kind] : NOT_FOUND_TIPS).map((tip, i) => (
            <View key={i} style={styles.tipRow}>
              <Text style={styles.tipBullet}>{'\u2022'}</Text>
              <Text style={styles.tipText}>{tip}</Text>
            </View>
          ))}
          <View style={styles.linkRow}>
            <TouchableOpacity onPress={startScan} accessibilityRole="button">
              <Text style={styles.linkText}>Search again</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => openHeartRateHelp('scan_empty', 'troubleshooting')}
              accessibilityRole="link"
            >
              <Text style={styles.linkText}>More help</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Text style={styles.supportingText}>
        Supports Bluetooth heart rate monitors and compatible watches.
      </Text>

      {/* ═══ TRACKING ═══ */}
      <Text style={styles.sectionTitle}>TRACKING</Text>

      <View style={styles.trackingCard}>
        <View style={styles.trackingRow}>
          <View style={styles.trackingBody}>
            <Text style={styles.trackingLabel}>Record heart rate</Text>
            <Text style={styles.trackingHint}>Save readings during workouts</Text>
          </View>
          <Switch
            value={hrSettings.hrRecordEnabled}
            onValueChange={toggleRecord}
            trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
            thumbColor={Colors.white}
            accessibilityLabel="Record heart rate"
          />
        </View>

        {user && (
          <>
            <View style={styles.trackingDivider} />
            <View style={styles.trackingRow}>
              <View style={styles.trackingBody}>
                <Text style={styles.trackingLabel}>Sync to account</Text>
                <Text style={styles.trackingHint}>Back up readings across devices</Text>
              </View>
              <Switch
                value={consent === 'granted'}
                onValueChange={toggleCloudSaving}
                disabled={consent == null}
                trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                thumbColor={Colors.white}
                accessibilityLabel="Sync to account"
              />
            </View>
          </>
        )}
      </View>

      {/* ═══ TRAINING ZONES ═══ */}
      <Text style={styles.sectionTitle}>TRAINING ZONES</Text>

      {/* Heart rate zones card with colored bar preview */}
      <TouchableOpacity
        style={styles.zonesCard}
        onPress={() => { hapticTap(); router.push(settingsHref(segments, '/settings/heart-rate-zones') as any); }}
        activeOpacity={0.7}
        accessibilityRole="button"
      >
        <View style={styles.zonesIconWrap}>
          <Ionicons name="pulse-outline" size={22} color={Colors.textSecondary} />
        </View>
        <View style={styles.zonesBody}>
          <Text style={styles.zonesLabel}>Heart rate zones</Text>
          <Text style={styles.zonesHint}>Configure your 5 training zones</Text>
          {/* Colored zone bar preview */}
          <View style={styles.zoneBarRow}>
            {zones.map((zone) => {
              const width = barTotal > 0
                ? ((zone.max - zone.min + 1) / (barTotal + 1)) * 100
                : 20;
              return (
                <View
                  key={zone.id}
                  style={[
                    styles.zoneBarSegment,
                    { width: `${width}%`, backgroundColor: zoneColor(zone.id) },
                  ]}
                />
              );
            })}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
      </TouchableOpacity>

      {/* Heart rate announcements — navigate to audio settings */}
      <TouchableOpacity
        style={styles.navRow}
        onPress={() => { hapticTap(); router.push(settingsHref(segments, '/settings/audio') as any); }}
        activeOpacity={0.7}
        accessibilityRole="link"
      >
        <Ionicons name="volume-medium-outline" size={20} color={Colors.accent} />
        <Text style={styles.navRowText}>Heart rate announcements</Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
      </TouchableOpacity>

      {/* Connection help — navigate to external help */}
      <TouchableOpacity
        style={styles.navRow}
        onPress={() => { hapticTap(); openHeartRateHelp('settings'); }}
        activeOpacity={0.7}
        accessibilityRole="link"
      >
        <Ionicons name="help-circle-outline" size={20} color={Colors.accent} />
        <Text style={styles.navRowText}>Connection help</Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
      </TouchableOpacity>

      {/* Privacy footer */}
      <Text style={styles.privacyText}>
        Your heart rate data is private.{' '}
        <Text style={styles.linkText} onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>
          Privacy policy
        </Text>
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },

  // Section headers
  sectionTitle: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 0.5,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },

  // ── Device section ──
  deviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    gap: Spacing.md,
  },
  deviceIconWrap: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deviceBody: { flex: 1 },
  deviceName: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  deviceStatus: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 2,
  },
  connectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.primary + '18',
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
    marginTop: Spacing.sm,
  },
  connectButtonActive: {
    backgroundColor: Colors.surface,
  },
  disconnectButton: {
    backgroundColor: Colors.surface,
    borderColor: Colors.surfaceLight,
  },
  disconnectButtonText: {
    color: Colors.textSecondary,
  },
  connectButtonText: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.primary,
  },

  supportingText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: Spacing.sm,
    lineHeight: 18,
  },

  // ── Issue / scan results ──
  issueBox: {
    backgroundColor: Colors.warning + '12',
    borderColor: Colors.warning + '33',
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
  issueTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  issueText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  tipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  tipBullet: {
    fontSize: FontSize.sm,
    color: Colors.warning,
    lineHeight: 20,
  },
  tipText: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.lg,
    marginTop: Spacing.xs,
  },
  foundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.sm,
  },
  foundName: {
    flex: 1,
    fontSize: FontSize.md,
    color: Colors.textPrimary,
  },
  pairText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },

  // ── Tracking section ──
  trackingCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  trackingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  trackingBody: { flex: 1 },
  trackingLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  trackingHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
    lineHeight: 18,
  },
  trackingDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.surfaceLight,
    marginHorizontal: Spacing.md,
  },

  // ── Training Zones section ──
  zonesCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  zonesIconWrap: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zonesBody: { flex: 1 },
  zonesLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  zonesHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
  zoneBarRow: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    gap: 2,
    marginTop: Spacing.sm,
  },
  zoneBarSegment: {
    height: 6,
    borderRadius: 2,
  },

  // ── Navigation rows ──
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xs,
    marginTop: Spacing.xs,
  },
  navRowText: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '500',
    color: Colors.accent,
  },

  // ── Shared ──
  hint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: Spacing.sm,
    lineHeight: 18,
  },
  linkText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.accent,
  },
  privacyText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: Spacing.lg,
    lineHeight: 18,
  },
});
