/**
 * Global toast that surfaces Strava upload progress and results.
 *
 * Mounted once in the root layout so it's visible on every screen.
 * When the user taps "Upload to Strava" and navigates away, this
 * toast keeps them informed without blocking navigation.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
  Linking,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onUploadEvent, type UploadEvent } from './stravaService';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

const STRAVA_ORANGE = '#FC5200';
const TOAST_VISIBLE_MS = 4000;
const SLIDE_DURATION_MS = 300;

interface ToastState {
  type: 'started' | 'success' | 'error';
  message: string;
  activityUrl?: string;
}

export function StravaUploadToast() {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const translateY = useRef(new Animated.Value(-120)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = (next: ToastState) => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setToast(next);
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: true,
      tension: 80,
      friction: 12,
    }).start();

    if (next.type !== 'started') {
      hideTimer.current = setTimeout(hide, TOAST_VISIBLE_MS);
    }
  };

  const hide = () => {
    Animated.timing(translateY, {
      toValue: -120,
      duration: SLIDE_DURATION_MS,
      useNativeDriver: true,
    }).start(() => setToast(null));
  };

  useEffect(() => {
    return onUploadEvent((event: UploadEvent) => {
      switch (event.type) {
        case 'started':
          // Auto-uploads already show "Uploads to Strava when you're done"
          // on the finished screen, so skip the "started" toast for those.
          if (event.trigger === 'auto') break;
          show({ type: 'started', message: 'Uploading to Strava…' });
          break;
        case 'success':
          show({
            type: 'success',
            message: 'Uploaded to Strava',
            activityUrl: event.activityUrl,
          });
          break;
        case 'error':
          show({ type: 'error', message: event.error });
          break;
      }
    });
  }, []);

  if (!toast) return null;

  const icon =
    toast.type === 'started'
      ? 'cloud-upload-outline'
      : toast.type === 'success'
        ? 'checkmark-circle'
        : 'alert-circle';

  const iconColor =
    toast.type === 'error' ? Colors.danger : toast.type === 'success' ? Colors.primary : '#FFFFFF';

  const handlePress = () => {
    if (toast.type === 'success' && toast.activityUrl) {
      Linking.openURL(toast.activityUrl);
    }
    hide();
  };

  return (
    <Animated.View
      style={[
        styles.wrapper,
        { paddingTop: insets.top + Spacing.xs, transform: [{ translateY }] },
      ]}
      pointerEvents="box-none"
    >
      <TouchableOpacity
        style={styles.toast}
        activeOpacity={0.85}
        onPress={handlePress}
        accessibilityRole="alert"
      >
        <Ionicons name={icon} size={18} color={iconColor} />
        <Text style={styles.text} numberOfLines={2}>
          {toast.message}
        </Text>
        {toast.type === 'success' && toast.activityUrl && (
          <Text style={styles.viewText}>View</Text>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: STRAVA_ORANGE + '40',
    width: '100%',
    maxWidth: 420,
    // subtle shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  text: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  viewText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: STRAVA_ORANGE,
  },
});
