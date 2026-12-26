import { describe, expect, it } from 'vitest';

import {
  compareVersions,
  hasAnyUpdate,
  hasCoreUpdate,
  hasPanelUpdate,
  isUpdateStale,
  needsCoreBeforePanel,
  parseInsufficientSpaceDetail,
  type UpdatesState,
} from '../index';

const BASE_STATE: UpdatesState = {
  enabled: false,
  route: { mode: 'direct' },
  channel: 'testing',
  feedConfigured: true,
  packageManagerAvailable: true,
  installedMetabox: '0.1.0',
  installedCore: '1.14.0-alpha.14-extended-2.10.2',
  pinnedCore: '1.14.0-alpha.14-extended-2.10.2',
};

describe('Update model', () => {
  it('compares SemVer and fork versions accurately', () => {
    expect(compareVersions('0.2.0', '0.1.0')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0', '0.2.0-rc.1')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0-rc.10', '0.2.0-rc.2')).toBeGreaterThan(0);
    expect(compareVersions('v0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('1.14.0-alpha.14-extended-2.10.3', '1.14.0-alpha.14-extended-2.10.2')).toBeGreaterThan(0);
    expect(compareVersions('1.14.0-alpha.14-extended-2.10.10', '1.14.0-alpha.14-extended-2.10.2')).toBeGreaterThan(0);
    expect(compareVersions('1.14.0-alpha.14-extended-2.10.2', '1.14.0-alpha.14-extended-2.10.2')).toBe(0);
    expect(compareVersions('1.14.10-extended-2.7.6', '1.14.10')).toBeGreaterThan(0);
    expect(compareVersions('1.14.10', '1.14.10-extended-2.7.6')).toBeLessThan(0);
    expect(compareVersions('1.14.10-extended-2.7.6', '1.14.10.2.7.6')).toBe(0);
    expect(compareVersions('1.14.10-extended-2.7.6', '1.14.10-rc.1')).toBeGreaterThan(0);
  });

  it('detects panel-only, core-only, and chained updates', () => {
    expect(hasAnyUpdate(BASE_STATE)).toBe(false);

    const panelOnly: UpdatesState = {
      ...BASE_STATE,
      metabox: { latest: '0.2.0-rc.1', source: 'feed' },
      core: { latest: '1.14.0-alpha.14-extended-2.10.2' },
    };
    expect(hasPanelUpdate(panelOnly)).toBe(true);
    expect(hasCoreUpdate(panelOnly)).toBe(false);
    expect(needsCoreBeforePanel(panelOnly)).toBe(false);
    expect(hasAnyUpdate(panelOnly)).toBe(true);

    const both: UpdatesState = {
      ...panelOnly,
      core: { latest: '1.14.0-alpha.14-extended-2.10.3' },
    };
    expect(hasCoreUpdate(both)).toBe(true);
    expect(needsCoreBeforePanel(both)).toBe(true);

    const missingInstalledCore: UpdatesState = {
      ...BASE_STATE,
      installedCore: undefined,
      core: { latest: '1.14.10-extended-2.7.6' },
    };
    expect(hasCoreUpdate(missingInstalledCore)).toBe(true);
    expect(needsCoreBeforePanel(missingInstalledCore)).toBe(true);
    expect(hasAnyUpdate(missingInstalledCore)).toBe(true);

    expect(
      hasCoreUpdate({
        ...missingInstalledCore,
        installedCore: '',
      })
    ).toBe(true);
    expect(
      hasCoreUpdate({
        ...BASE_STATE,
        installedCore: undefined,
        core: undefined,
      })
    ).toBe(false);
  });

  it('marks cached check results as stale when a subsequent check fails', () => {
    expect(isUpdateStale(BASE_STATE)).toBe(false);
    expect(
      isUpdateStale({
        ...BASE_STATE,
        lastErrorCode: 'sources_unavailable',
      })
    ).toBe(false);
    expect(
      isUpdateStale({
        ...BASE_STATE,
        checkedAt: 1_760_000_000,
        lastErrorCode: 'sources_unavailable',
      })
    ).toBe(true);
  });

  it('parses insufficient_space details only for known resources', () => {
    expect(
      parseInsufficientSpaceDetail({
        resource: 'tmp',
        needed_bytes: 52_428_800,
        available_bytes: 16_777_216,
      })
    ).toEqual({
      resource: 'tmp',
      neededBytes: 52_428_800,
      availableBytes: 16_777_216,
    });
    expect(
      parseInsufficientSpaceDetail({
        resource: 'unknown',
        needed_bytes: 10,
        available_bytes: 5,
      })
    ).toBeNull();
  });
});
