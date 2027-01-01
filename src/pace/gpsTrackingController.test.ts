import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGpsTrackingController,
  type GpsNativeAdapter,
  type GpsPermissionStatus,
} from './gpsTrackingController';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeNative(options?: {
  permission?: GpsPermissionStatus | (() => Promise<GpsPermissionStatus>);
  startDelay?: Promise<void>;
}) {
  let starts = 0;
  let stops = 0;
  let activeSubs = 0;
  const adapter: GpsNativeAdapter = {
    async getForegroundPermission() {
      if (typeof options?.permission === 'function') return options.permission();
      return options?.permission ?? 'granted';
    },
    async startSubscriptions() {
      starts += 1;
      if (options?.startDelay) await options.startDelay;
      activeSubs += 1;
    },
    async stopSubscriptions() {
      stops += 1;
      activeSubs = 0;
    },
  };
  return {
    adapter,
    starts: () => starts,
    stops: () => stops,
    activeSubs: () => activeSubs,
  };
}

describe('createGpsTrackingController', () => {
  it('is idempotent for concurrent start requests', async () => {
    const gate = deferred<GpsPermissionStatus>();
    const native = createFakeNative({ permission: () => gate.promise });
    const gps = createGpsTrackingController(native.adapter);

    const first = gps.start();
    const second = gps.start();
    gate.resolve('granted');
    await Promise.all([first, second]);

    assert.equal(native.starts(), 1);
    assert.equal(native.activeSubs(), 1);
    assert.equal(gps.isActive(), true);
  });

  it('does not create a second subscription when start is called while already active', async () => {
    const native = createFakeNative();
    const gps = createGpsTrackingController(native.adapter);
    await gps.start();
    await gps.start();
    assert.equal(native.starts(), 1);
    assert.equal(gps.isActive(), true);
  });

  it('cancels a pending start when stop wins the race', async () => {
    const gate = deferred<GpsPermissionStatus>();
    const native = createFakeNative({ permission: () => gate.promise });
    const gps = createGpsTrackingController(native.adapter);

    const pending = gps.start();
    const stopped = gps.stop();
    gate.resolve('granted');
    await Promise.all([pending, stopped]);

    assert.equal(gps.isActive(), false);
    assert.equal(gps.isDesired(), false);
    assert.equal(native.activeSubs(), 0);
  });

  it('does not reactivate GPS after a rapid start/stop/start sequence', async () => {
    const firstPermission = deferred<GpsPermissionStatus>();
    let permissionCalls = 0;
    const native = createFakeNative({
      permission: () => {
        permissionCalls += 1;
        return permissionCalls === 1 ? firstPermission.promise : Promise.resolve('granted');
      },
    });
    const gps = createGpsTrackingController(native.adapter);

    const firstStart = gps.start();
    const stopDuring = gps.stop();
    const secondStart = gps.start();
    firstPermission.resolve('granted');
    await Promise.all([firstStart, stopDuring, secondStart]);

    assert.equal(gps.isActive(), true);
    assert.equal(native.activeSubs(), 1);
  });

  it('leaves the tracker recoverable after a permission failure', async () => {
    let status: GpsPermissionStatus = 'denied';
    const native = createFakeNative({ permission: () => Promise.resolve(status) });
    const gps = createGpsTrackingController(native.adapter);

    await gps.start();
    assert.equal(gps.isActive(), false);
    assert.equal(gps.permissionStatus(), 'denied');
    assert.equal(native.starts(), 0);

    status = 'granted';
    await gps.start();
    assert.equal(gps.isActive(), true);
    assert.equal(native.activeSubs(), 1);
  });

  it('releases subscriptions on dispose even during a pending start', async () => {
    const gate = deferred<void>();
    const native = createFakeNative({ startDelay: gate.promise });
    const gps = createGpsTrackingController(native.adapter);

    const pending = gps.start();
    const disposed = gps.dispose();
    gate.resolve();
    await Promise.all([pending, disposed]);

    assert.equal(gps.isActive(), false);
    assert.equal(native.activeSubs(), 0);
  });

  it('keeps GPS off when the desired activity no longer needs it', async () => {
    const native = createFakeNative();
    const gps = createGpsTrackingController(native.adapter);
    await gps.start();
    await gps.stop();
    assert.equal(gps.isActive(), false);
    assert.equal(native.activeSubs(), 0);
  });
});
