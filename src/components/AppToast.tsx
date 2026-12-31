/**
 * Brief confirmation toast for non-blocking status messages.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

const TOAST_VISIBLE_MS = 2400;
const TOAST_ACTION_VISIBLE_MS = 4000;
const SLIDE_DURATION_MS = 220;

export interface AppToastAction {
  label: string;
  onPress: () => void;
}

export interface AppToastOptions {
  message: string;
  action?: AppToastAction;
}

type ToastListener = (toast: AppToastOptions) => void;

const listeners = new Set<ToastListener>();

export function showAppToast(toast: string | AppToastOptions): void {
  const next = typeof toast === 'string' ? { message: toast } : toast;
  listeners.forEach((listener) => listener(next));
}

export function AppToast() {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<AppToastOptions | null>(null);
  const translateY = useRef(new Animated.Value(-120)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = () => {
    Animated.timing(translateY, {
      toValue: -120,
      duration: SLIDE_DURATION_MS,
      useNativeDriver: true,
    }).start(() => setToast(null));
  };

  useEffect(() => {
    const listener: ToastListener = (next) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      setToast(next);
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        tension: 80,
        friction: 12,
      }).start();
      hideTimer.current = setTimeout(
        hide,
        next.action ? TOAST_ACTION_VISIBLE_MS : TOAST_VISIBLE_MS,
      );
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [translateY]);

  if (!toast) return null;

  const handleAction = () => {
    toast.action?.onPress();
    hide();
  };

  return (
    <Animated.View
      style={[styles.wrapper, { paddingTop: insets.top + Spacing.xs, transform: [{ translateY }] }]}
      pointerEvents="box-none"
    >
      <View style={styles.toast} accessibilityRole="alert">
        <TouchableOpacity
          style={styles.body}
          activeOpacity={0.85}
          onPress={hide}
          accessibilityRole="button"
          accessibilityLabel={toast.message}
        >
          <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />
          <Text style={styles.text} numberOfLines={2}>
            {toast.message}
          </Text>
        </TouchableOpacity>
        {toast.action ? (
          <TouchableOpacity
            onPress={handleAction}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={toast.action.label}
          >
            <Text style={styles.actionText}>{toast.action.label}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9998,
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
    borderColor: Colors.primary + '40',
    width: '100%',
    maxWidth: 420,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  text: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  actionText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.primary,
  },
});
