/**
 * Serializes GPS start/stop so concurrent requests cannot create duplicate
 * native subscriptions, and a late permission response cannot restart
 * tracking after the workout has already moved on.
 *
 * React state is not used as the source of truth: native location APIs are
 * asynchronous, so the controller keeps desired state, a generation token,
 * and the in-flight operation on refs owned by the caller.
 */

export type GpsPermissionStatus = 'undetermined' | 'granted' | 'denied';

export interface GpsNativeAdapter {
  getForegroundPermission: () => Promise<GpsPermissionStatus>;
  /** Begin native subscriptions. Must be safe to call only when none are active. */
  startSubscriptions: (generation: number) => Promise<void>;
  /** Release native subscriptions. Must be safe when none are active. */
  stopSubscriptions: () => Promise<void>;
}

export interface GpsTrackingController {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  /** True only after native subscriptions have actually started. */
  isActive: () => boolean;
  /** True when the latest request wants GPS on, including while a start is pending. */
  isDesired: () => boolean;
  permissionStatus: () => GpsPermissionStatus;
  /** Cancel any in-flight start and release subscriptions. */
  dispose: () => Promise<void>;
}

export function createGpsTrackingController(native: GpsNativeAdapter): GpsTrackingController {
  let generation = 0;
  let desired = false;
  let active = false;
  let disposed = false;
  let permission: GpsPermissionStatus = 'undetermined';
  let chain: Promise<void> = Promise.resolve();
  let startInFlight: Promise<void> | null = null;

  const enqueue = (work: () => Promise<void>): Promise<void> => {
    const run = chain.then(work, work);
    chain = run.then(() => undefined, () => undefined);
    return run;
  };

  const start = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    desired = true;
    if (active) return chain;
    if (startInFlight) return startInFlight;
    const token = ++generation;
    startInFlight = enqueue(async () => {
      if (disposed || !desired || token !== generation) return;
      if (active) return;

      let status: GpsPermissionStatus;
      try {
        status = await native.getForegroundPermission();
      } catch {
        permission = 'denied';
        return;
      }
      permission = status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
      if (status !== 'granted') {
        permission = 'denied';
        return;
      }
      if (disposed || !desired || token !== generation) return;

      try {
        await native.startSubscriptions(token);
      } catch {
        active = false;
        try {
          await native.stopSubscriptions();
        } catch {
          // Leave the tracker recoverable; a later start can retry.
        }
        return;
      }

      if (disposed || !desired || token !== generation) {
        active = false;
        try {
          await native.stopSubscriptions();
        } catch {
          // Stop is best-effort after a cancelled start.
        }
        return;
      }
      active = true;
    }).finally(() => {
      if (token === generation) startInFlight = null;
    });
    return startInFlight;
  };

  const stop = (): Promise<void> => {
    desired = false;
    generation += 1;
    active = false;
    startInFlight = null;
    return enqueue(async () => {
      try {
        await native.stopSubscriptions();
      } catch {
        // Stop must remain safe even if the native layer is already idle.
      }
    });
  };

  return {
    start,
    stop,
    isActive: () => active,
    isDesired: () => desired,
    permissionStatus: () => permission,
    dispose: () => {
      disposed = true;
      return stop();
    },
  };
}
