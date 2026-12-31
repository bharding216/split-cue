/**
 * Shared device capability snapshot, refreshed on mount, focus, foreground,
 * and explicit preference changes. Stale async results are ignored.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { readDeviceCapabilities } from '../readiness/deviceCapabilities';
import { CHECKING_CAPABILITIES, type DeviceCapabilities } from '../readiness/types';
import { useHeartRateMonitor } from './useHeartRateMonitor';

let listenerCount = 0;
const listeners = new Set<(caps: DeviceCapabilities) => void>();
let latest: DeviceCapabilities = CHECKING_CAPABILITIES;
let inFlight: Promise<void> | null = null;
let generation = 0;
let appStateBound = false;

function publish(next: DeviceCapabilities) {
  latest = next;
  listeners.forEach((listener) => listener(next));
}

export async function refreshDeviceCapabilities(): Promise<DeviceCapabilities> {
  const gen = ++generation;
  const run = (async () => {
    try {
      const next = await readDeviceCapabilities();
      if (gen !== generation) return;
      publish(next);
    } catch {
      if (gen !== generation) return;
      publish({ ...CHECKING_CAPABILITIES, status: 'ready' });
    }
  })();
  inFlight = run.then(() => undefined);
  await inFlight;
  return latest;
}

function ensureAppStateListener() {
  if (appStateBound) return;
  appStateBound = true;
  AppState.addEventListener('change', (next) => {
    if (next === 'active' && listenerCount > 0) {
      refreshDeviceCapabilities().catch(() => {});
    }
  });
}

export function useDeviceCapabilities(options?: { connectHeartRate?: boolean }): {
  capabilities: DeviceCapabilities;
  refresh: () => Promise<DeviceCapabilities>;
} {
  const connectHeartRate = options?.connectHeartRate ?? false;
  const hr = useHeartRateMonitor(connectHeartRate);
  const [capabilities, setCapabilities] = useState<DeviceCapabilities>(latest);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    listenerCount += 1;
    ensureAppStateListener();
    const onChange = (next: DeviceCapabilities) => {
      if (mounted.current) setCapabilities(next);
    };
    listeners.add(onChange);
    refreshDeviceCapabilities().catch(() => {});
    return () => {
      mounted.current = false;
      listeners.delete(onChange);
      listenerCount = Math.max(0, listenerCount - 1);
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshDeviceCapabilities().catch(() => {});
    }, []),
  );

  const merged: DeviceCapabilities = {
    ...capabilities,
    heartRate: {
      paired: hr.device === undefined ? capabilities.heartRate.paired : !!hr.device,
      connection:
        hr.device === undefined
          ? 'checking'
          : hr.connection,
      bpm: hr.bpm,
      noReadings: hr.noReadings,
    },
  };

  const refresh = useCallback(() => refreshDeviceCapabilities(), []);

  return { capabilities: merged, refresh };
}

export function getSharedCapabilityListenerCount(): number {
  return listenerCount;
}
