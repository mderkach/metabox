import { describe, expect, it, vi } from 'vitest';

import { DaemonStatusSchema } from '../api/Daemon.schema';
import {
  toClashConfigs,
  toDaemonStatus,
  toServiceFrame,
  toServiceState,
  toSystemFrame,
  toTrafficFrame,
} from '../model/Daemon.adapter';
import { APPLY_PHASE, SERVICE_STATUS } from '../model/Daemon.model';
import {
  CLASH_CONFIGS_FIXTURE,
  DAEMON_STATUS_FIXTURE,
  OUTBOUND_SYSTEM_FIXTURE,
  RECOVERY_FIXTURE,
  SERVICE_RUNNING_FIXTURE,
  SERVICE_UNREAD_FIXTURE,
  SYSTEM_FIXTURE,
} from './Daemon.fixture';

describe('toDaemonStatus', () => {
  it('converts the daemon response to the model', () => {
    const status = toDaemonStatus(DAEMON_STATUS_FIXTURE);

    expect(status.version).toBe(DAEMON_STATUS_FIXTURE.version);
    expect(status.singboxVersion).toBe(DAEMON_STATUS_FIXTURE.core.version);
    expect(status.singboxTags).toEqual(DAEMON_STATUS_FIXTURE.core.build?.tags);
    expect(status.configPath).toBe(DAEMON_STATUS_FIXTURE.config_path);
  });

  it('exposes the recorded subscription recovery and accepts status from a daemon without the field', () => {
    expect(toDaemonStatus({ ...DAEMON_STATUS_FIXTURE, recovery: RECOVERY_FIXTURE }).recovery).toEqual(RECOVERY_FIXTURE);
    expect(toDaemonStatus(DAEMON_STATUS_FIXTURE).recovery).toBeUndefined();
  });

  it('reads an unknown apply stage as a failure, not as a confirmation', () => {
    const status = toDaemonStatus({
      ...DAEMON_STATUS_FIXTURE,
      transaction: { id: 'a', phase: 'teleporting', window: 0 },
    });

    expect(status.transaction?.phase).toBe(APPLY_PHASE.Failed);
  });

  it('does not accept a response without the daemon version', () => {
    expect(DaemonStatusSchema.safeParse({ singbox_version: '1.14.0' }).success).toBe(false);
  });
});

describe('toServiceState', () => {
  it('converts the service state to the model', () => {
    const state = toServiceState(SERVICE_RUNNING_FIXTURE);

    expect(state.status).toBe(SERVICE_STATUS.Running);
    expect(state.binary).toBe(SERVICE_RUNNING_FIXTURE.binary);
  });

  it('reads an unknown state as a crash, not as running', () => {
    const state = toServiceState({ ...SERVICE_RUNNING_FIXTURE, status: 'zombie' });

    expect(state.status).toBe(SERVICE_STATUS.Failed);
  });

  it('carries the read failure code together with the daemon text', () => {
    const state = toServiceState(SERVICE_UNREAD_FIXTURE);

    expect(state.lastErrorCode).toBe('service_state_unread');
    expect(state.lastError).toBe(SERVICE_UNREAD_FIXTURE.lastError);
  });

  it('drops an unknown code, keeps the daemon text', () => {
    const state = toServiceState({ ...SERVICE_UNREAD_FIXTURE, lastErrorCode: 'procd_gone' });

    expect(state.lastErrorCode).toBeUndefined();
    expect(state.lastError).toBe(SERVICE_UNREAD_FIXTURE.lastError);
  });
});

describe('toClashConfigs', () => {
  it('converts Clash API keys to the model', () => {
    const configs = toClashConfigs(CLASH_CONFIGS_FIXTURE);

    expect(configs.mode).toBe(CLASH_CONFIGS_FIXTURE.mode);
    expect(configs.modeList).toEqual(CLASH_CONFIGS_FIXTURE['mode-list']);
    expect(configs.logLevel).toBe(CLASH_CONFIGS_FIXTURE['log-level']);
    expect(configs.bindAddress).toBe(CLASH_CONFIGS_FIXTURE['bind-address']);
  });

  it('keeps the mode from the config rules as is, instead of replacing it with the default mode', () => {
    const configs = toClashConfigs({ ...CLASH_CONFIGS_FIXTURE, mode: 'Proxy', 'mode-list': ['Rule', 'Proxy'] });

    expect(configs.mode).toBe('Proxy');
    expect(configs.modeList).toEqual(['Rule', 'Proxy']);
  });
});

describe('stream frames', () => {
  it('rejects an unrecognized frame instead of crashing the subscription', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(toTrafficFrame({ up: 'много' })).toBeNull();
    expect(toServiceFrame({})).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);

    warn.mockRestore();
  });

  it('converts a valid frame to the model', () => {
    expect(toTrafficFrame({ up: 10, down: 20 })).toEqual({ up: 10, down: 20 });
    expect(toServiceFrame(SERVICE_RUNNING_FIXTURE)?.status).toBe(SERVICE_STATUS.Running);
  });
});

describe('system telemetry', () => {
  it('keeps the uplink share and the outbound and server counters from the same frame', () => {
    expect(toSystemFrame(OUTBOUND_SYSTEM_FIXTURE)).toMatchObject({
      share: OUTBOUND_SYSTEM_FIXTURE.share,
      outbounds: OUTBOUND_SYSTEM_FIXTURE.outbounds,
      servers: OUTBOUND_SYSTEM_FIXTURE.servers,
      blocked: OUTBOUND_SYSTEM_FIXTURE.blocked,
    });
  });

  it('keeps a default-route counter separate from the named outbound total', () => {
    const frame = OUTBOUND_SYSTEM_FIXTURE;
    const final = { bytes: 1_048_576, rate: 128, origin: 'computed' };
    const [direct, proxy] = frame.outbounds;
    const outbounds = [{ ...direct, final }, proxy];

    expect(toSystemFrame({ ...frame, outbounds })?.outbounds).toEqual(outbounds);
  });

  it('retains a tag whose spelling is reserved as a JavaScript object key', () => {
    const frame = OUTBOUND_SYSTEM_FIXTURE;
    const outbounds = [...frame.outbounds, { ...frame.outbounds[0], tag: '__proto__' }];

    expect(toSystemFrame({ ...frame, outbounds })?.outbounds).toEqual(outbounds);
  });

  it('distinguishes an unavailable blocked count from zero blocked connections', () => {
    const frame = OUTBOUND_SYSTEM_FIXTURE;
    const blocked = {
      origin: 'computed',
      reject: { used: true, visible: false },
      block: { used: false, visible: true },
    };

    expect(toSystemFrame({ ...frame, blocked })?.blocked).toEqual(blocked);
    expect(toSystemFrame({ ...frame, blocked: { ...frame.blocked, count: 0 } })?.blocked?.count).toBe(0);
  });

  it('keeps the reason a blocked total is incomplete after the log becomes visible', () => {
    const frame = OUTBOUND_SYSTEM_FIXTURE;
    const blocked = {
      origin: 'computed',
      incomplete: true,
      reject: { used: true, visible: true },
      block: { used: true, visible: true },
    };

    expect(toSystemFrame({ ...frame, blocked })?.blocked).toEqual(blocked);
  });

  it('accepts an older daemon frame without outbound telemetry', () => {
    const stat = toSystemFrame(SYSTEM_FIXTURE);

    expect(stat?.share).toEqual(SYSTEM_FIXTURE.share);
    expect(stat?.outbounds).toBeUndefined();
    expect(stat?.servers).toBeUndefined();
    expect(stat?.blocked).toBeUndefined();
  });
});
