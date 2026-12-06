import { describe, expect, it } from 'vitest';

import { toDataplane } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';

import { sameNetworks, settingsCandidate, settingsChanged, settingsValues } from '../model/DataplaneSettings.model';

const MODEL = toDataplane({ body: DATAPLANE_FIXTURE, etag: 'saved' }).model;

describe('settings candidate', () => {
  it('changes only the three owned fields and preserves all other saved values', () => {
    const current = { ...MODEL, aclMode: 'custom', ipv6: true, sourceIpExclude: ['192.0.2.0/24'], selfMark: 450 };
    const initial = settingsValues(current);
    const draft = { enabled: false, dnsHijack: false, lanInterface: ['br-guest', 'custom-missing'] };
    expect(settingsCandidate(current, initial, draft)).toEqual({ ...current, ...draft });
  });

  it('rebases only actual local edits onto fresh saved values', () => {
    const initial = settingsValues(MODEL);
    const current = {
      ...MODEL,
      enabled: false,
      lanInterface: ['changed-externally'],
      sourceMac: ['AA:BB:CC:DD:EE:FF'],
    };
    expect(settingsCandidate(current, initial, { ...initial, dnsHijack: false })).toEqual({
      ...current,
      dnsHijack: false,
    });
  });

  it('does not replace missing saved values during unrelated edits', () => {
    const model = { ...MODEL, lanInterface: ['custom-missing', 'br-lan'] };
    const initial = settingsValues(model);
    expect(settingsCandidate(model, initial, { ...initial, enabled: false }).lanInterface).toEqual(model.lanInterface);
  });

  it('compares networks as sets and considers a reverted selection unchanged', () => {
    const initial = settingsValues({ ...MODEL, lanInterface: ['br-lan', 'br-guest'] });
    const current = { ...MODEL, lanInterface: ['br-guest', 'br-lan'] };
    expect(sameNetworks(initial.lanInterface, current.lanInterface)).toBe(true);
    expect(
      settingsChanged(
        current,
        settingsCandidate(current, initial, { ...initial, lanInterface: ['br-guest', 'br-lan'] })
      )
    ).toBe(false);
    expect(settingsChanged(current, { ...current, lanInterface: ['br-lan'] })).toBe(true);
  });
});
