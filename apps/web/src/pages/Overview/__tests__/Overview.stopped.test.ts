import { describe, expect, it } from 'vitest';

import { APPLY_PHASE, SERVICE_STATUS, type ApplyTransaction } from '@entities/Daemon';

import { toStoppedCause, toStoppedNetworkEffect, type StoppedInterceptionObservation } from '../model/Overview.stopped';

const RETAINED: StoppedInterceptionObservation = {
  traffic: 'installed',
  dns: 'installed',
  fresh: true,
  explicitStop: false,
};
const REMOVED: StoppedInterceptionObservation = { traffic: 'removed', dns: 'removed', fresh: true, explicitStop: true };

describe('stopped network effect', () => {
  it('warns about external access and DNS only when a crash left both kinds of interception installed', () => {
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Failed, RETAINED)).toBe('stopped.retained');
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Failed, { ...RETAINED, traffic: 'unknown' })).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Failed, { ...RETAINED, dns: 'removed' })).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Failed, { ...RETAINED, fresh: false })).toBeNull();
  });

  it('allows a direct-access message only after explicit Stop and observed removal of both', () => {
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Stopped, REMOVED)).toBe('stopped.removed');
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Stopped, { ...REMOVED, dns: 'unknown' })).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Stopped, { ...REMOVED, explicitStop: false })).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Stopped, { ...REMOVED, fresh: false })).toBeNull();
  });

  it('makes no network claim from a service state alone or observations for a different state', () => {
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Failed)).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Stopped)).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Failed, REMOVED)).toBeNull();
    expect(toStoppedNetworkEffect(SERVICE_STATUS.Stopped, RETAINED)).toBeNull();
  });
});

describe('stopped cause', () => {
  const transaction: ApplyTransaction = {
    id: 'apply-1',
    window: 0,
    phase: APPLY_PHASE.Failed,
    reasonCode: 'rollback_failed',
    reason: 'restore:\n  cannot restart\n',
  };

  it.each([SERVICE_STATUS.Failed, SERVICE_STATUS.Stopped])('preserves the original rollback error for %s', (status) => {
    expect(toStoppedCause(status, 'core output', transaction)).toEqual({
      label: 'stopped.rollbackFailed',
      error: transaction.reason,
    });
  });

  it('only uses a terminal rollback failure', () => {
    expect(
      toStoppedCause(SERVICE_STATUS.Failed, 'core output', { ...transaction, phase: APPLY_PHASE.Applying })
    ).toEqual({
      label: 'stopped.failed',
      error: 'core output',
    });
  });

  it('ignores old crash output on an ordinary stop', () => {
    expect(toStoppedCause(SERVICE_STATUS.Stopped, 'old crash output')).toEqual({
      label: 'stopped.resume',
    });
  });
});
