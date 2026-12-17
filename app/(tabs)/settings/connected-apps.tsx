/**
 * Connected Apps — manage Strava and ChatGPT integrations.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
  Switch,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStrava } from '../../../src/strava/useStrava';
import {
  setStravaAutoUpload,
  STRAVA_AT_CAPACITY_MESSAGE,
} from '../../../src/strava/stravaService';
import { loadSettings, onSettingsSaved } from '../../../src/workout/workoutStorage';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';
import { hapticTap } from '../../../src/audio/haptics';
import { useLargeText } from '../../../src/hooks/useLargeText';
import { useChatGpt } from '../../../src/chatgpt/useChatGpt';
import { ChatGptSetupSheet } from '../../../src/components/ChatGptSetupSheet';

export default function ConnectedAppsScreen() {
  const large = useLargeText();
  const strava = useStrava();
  const chatGpt = useChatGpt();
  const [autoUpload, setAutoUpload] = useState(false);
  const [setupSheetVisible, setSetupSheetVisible] = useState(false);

  useEffect(() => {
    const refresh = () => {
      loadSettings().then((s) => setAutoUpload(s.stravaAutoUpload)).catch(() => {});
    };
    refresh();
    return onSettingsSaved(refresh);
  }, []);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Strava */}
      <View style={styles.card}>
        <View style={[styles.row, large && styles.rowLarge]}>
          <View style={[styles.info, large && styles.infoStacked]}>
            <View style={styles.brand}>
              <Ionicons name="fitness-outline" size={22} color="#FC5200" />
              <Text style={styles.name}>Strava</Text>
            </View>
            {strava.isConnected ? (
              <Text style={styles.status}>
                Connected{strava.athleteName ? ` as ${strava.athleteName}` : ''}
              </Text>
            ) : (
              <Text style={styles.status}>
                Upload completed workouts to Strava
              </Text>
            )}
          </View>
          {strava.isConnected && (
            <TouchableOpacity
              style={styles.disconnectBtn}
              onPress={() => {
                hapticTap();
                strava.disconnect();
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Disconnect Strava"
            >
              <Text style={styles.disconnectText}>Disconnect</Text>
            </TouchableOpacity>
          )}
        </View>
        {strava.isConnected && (
          <View style={styles.autoRow}>
            <View style={styles.info}>
              <Text style={styles.autoLabel}>Automatically upload workouts</Text>
              <Text style={styles.autoHint}>
                {autoUpload
                  ? 'Every finished run goes to Strava.'
                  : 'Upload runs one at a time when you want to.'}
              </Text>
            </View>
            <Switch
              value={autoUpload}
              onValueChange={(v) => {
                setAutoUpload(v);
                setStravaAutoUpload(v, 'settings').catch(() => {});
              }}
              trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
              thumbColor={Colors.white}
              accessibilityLabel="Automatically upload workouts to Strava"
            />
          </View>
        )}
        {!strava.isConnected &&
          (strava.connecting ? (
            <ActivityIndicator color="#FC5200" style={styles.connecting} />
          ) : strava.atCapacity ? (
            <Text style={styles.capacityNote}>{STRAVA_AT_CAPACITY_MESSAGE}</Text>
          ) : (
            <TouchableOpacity
              style={styles.stravaConnectBtn}
              onPress={() => {
                hapticTap();
                strava.connect();
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Connect with Strava"
            >
              <Image
                source={require('../../../assets/strava/connect-with-strava.png')}
                style={styles.stravaConnectImage}
              />
            </TouchableOpacity>
          ))}
      </View>

      {/* ChatGPT */}
      <View style={styles.card}>
        <View style={[styles.row, large && styles.rowLarge]}>
          <View style={[styles.info, large && styles.infoStacked]}>
            <View style={styles.brand}>
              <Ionicons name="chatbubbles-outline" size={22} color="#10A37F" />
              <Text style={styles.name}>ChatGPT</Text>
            </View>
            {chatGpt.isConnected ? (
              <View>
                <Text style={styles.status}>Connected</Text>
                <Text style={styles.scopes}>
                  {chatGpt.connection?.scopes.includes('workouts:write')
                    ? 'Let ChatGPT view, analyze, and create new workouts'
                    : 'Can view, analyze, and create new workouts'}
                </Text>
              </View>
            ) : (
              <Text style={styles.status}>
                Can view and create workouts from your runs
              </Text>
            )}
          </View>
          {chatGpt.isConnected && (
            <TouchableOpacity
              style={styles.disconnectBtn}
              onPress={() => {
                hapticTap();
                Alert.alert(
                  'Disconnect ChatGPT',
                  'ChatGPT will no longer be able to access your SplitCue data. You can reconnect anytime from ChatGPT.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Disconnect',
                      style: 'destructive',
                      onPress: () => chatGpt.disconnect(),
                    },
                  ],
                );
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Disconnect ChatGPT"
            >
              <Text style={styles.disconnectText}>Disconnect</Text>
            </TouchableOpacity>
          )}
        </View>
        {chatGpt.loading ? (
          <ActivityIndicator color="#10A37F" style={styles.chatGptLoading} />
        ) : !chatGpt.isConnected ? (
          <TouchableOpacity
            style={styles.chatGptConnectBtn}
            onPress={() => {
              hapticTap();
              setSetupSheetVisible(true);
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Set up ChatGPT connection"
          >
            <Text style={styles.chatGptConnectText}>Set up</Text>
            <Ionicons name="arrow-forward" size={16} color={Colors.white} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ChatGptSetupSheet
        visible={setupSheetVisible}
        onClose={() => setSetupSheetVisible(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  card: {
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    marginBottom: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowLarge: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  infoStacked: {
    flex: 0,
    alignSelf: 'stretch',
  },
  info: {
    flex: 1,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  name: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  status: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
    marginLeft: 22 + Spacing.sm,
  },
  scopes: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
    marginLeft: 22 + Spacing.sm,
    lineHeight: 16,
  },
  autoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  autoLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  autoHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
  disconnectBtn: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  disconnectText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  connecting: {
    marginTop: Spacing.md,
    height: 48,
  },
  capacityNote: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  stravaConnectBtn: {
    alignSelf: 'center',
    marginTop: Spacing.md,
  },
  stravaConnectImage: {
    width: 237,
    height: 48,
  },
  chatGptLoading: {
    marginTop: Spacing.md,
    height: 44,
  },
  chatGptConnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: '#10A37F',
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.md,
    alignSelf: 'center',
    marginTop: Spacing.md,
  },
  chatGptConnectText: {
    color: Colors.white,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
