import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useMemo, useState } from 'react';

import { deviceLabel, useDeviceIndex, useDevices } from '@entities/Device';
import {
  filterRules,
  resolveRuleDeviceTarget,
  RULE_TARGET,
  toDeviceFilter,
  toDeviceGroups,
  toDeviceParam,
  toTargetFilter,
  toTargetGroups,
  toTargetParam,
  type RuleDeviceFilter,
  type RuleDeviceGroup,
  type RuleDeviceOption,
  type RuleRow,
  type RuleSearch,
  type RuleSetFilter,
  type RuleTargetFilter,
  type RuleTargetGroup,
} from '@entities/Rule';

export interface RuleFilterState {
  query: string;
  setQuery: (query: string) => void;
  /** Selected outbounds and actions, from the address. */
  target: RuleTargetFilter;
  /** Whether the target selection is restricted to outbounds (not standalone actions). */
  outboundOnly: boolean;
  setTarget: (target: RuleTargetFilter) => void;
  /** Selected LAN devices, from the address. */
  device: RuleDeviceFilter;
  setDevice: (device: RuleDeviceFilter) => void;
  /** Rule set from the address: arrives with a visit from the rule set catalog. */
  ruleSet: RuleSetFilter;
  setRuleSet: (ruleSet: RuleSetFilter) => void;
  /** Clear the search and all filters: show the whole list. */
  reset: () => void;
  /** Outbounds of the whole list, counted with the search and other facets but without their own selection. */
  targets: RuleTargetGroup[];
  /** LAN devices, counted with the search and other facets but without their own selection. */
  devices: RuleDeviceGroup[];
  /** Availability of the LAN-device inventory so the popover distinguishes loading/failure from empty search. */
  devicesState: 'loading' | 'unavailable' | 'ready';
  rules: RuleRow[];
}

function toDevicesState(isPending: boolean, isError: boolean): RuleFilterState['devicesState'] {
  if (isPending) {
    return 'loading';
  }

  return isError ? 'unavailable' : 'ready';
}

/**
 * Search and filtering by outbound, LAN device and rule set. Filtering is client-side: the whole config is already in
 * the panel, and up to 500 rules are filtered in fractions of a millisecond.
 *
 * Outbounds, devices and the rule set live in the address — a link to a filtered list can be shared, and the rule set
 * catalog leads to its rules — while the search remains screen state.
 */
export function useRuleFilter(rules: RuleRow[]): RuleFilterState {
  const [query, setQuery] = useState('');
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const deviceQuery = useDevices();
  const deviceIndex = useDeviceIndex();
  const ruleSet = search.rule_set ?? null;
  // The address serves values with structural sharing: the reference stands while the selection does not
  // change, and the filter is not recomputed on every render.
  const targetParam = search.target;
  const targetKind = search.targetKind;
  const deviceParam = search.device;
  const target = useMemo(() => toTargetFilter(targetParam), [targetParam]);
  const rawDevice = useMemo(() => toDeviceFilter(deviceParam), [deviceParam]);

  const { deviceOptions, device } = useMemo(() => {
    const knownDevices = deviceQuery.data ?? [];
    const options: RuleDeviceOption[] = knownDevices.map((entry) => ({
      id: entry.mac,
      ip: entry.ip,
      mac: entry.mac,
      label: entry.ip !== '' ? deviceLabel(entry.ip, deviceIndex) : entry.label,
    }));
    const byMac = new Map(options.map((entry) => [entry.mac.toLowerCase(), entry.id]));
    const byIp = new Map<string, string>();

    for (const entry of options) {
      if (entry.ip !== '' && !byIp.has(entry.ip)) {
        byIp.set(entry.ip, entry.id);
      }
    }

    const normalized: string[] = [];
    const seen = new Set<string>();
    const extraOptions: RuleDeviceOption[] = [];

    for (const value of rawDevice) {
      const trimmed = value.trim();
      const canonical = byMac.get(trimmed.toLowerCase()) ?? byIp.get(trimmed) ?? value;

      if (seen.has(canonical)) {
        continue;
      }

      seen.add(canonical);
      normalized.push(canonical);

      if (!options.some((entry) => entry.id === canonical)) {
        const resolved = resolveRuleDeviceTarget(canonical, []);

        extraOptions.push({
          id: canonical,
          ip: resolved?.ip ?? '',
          mac: resolved?.mac ?? '',
          label: deviceLabel(canonical, deviceIndex),
        });
      }
    }

    return {
      deviceOptions: [...options, ...extraOptions],
      device: normalized,
    };
  }, [deviceIndex, deviceQuery.data, rawDevice]);

  // A changed filter replaces the address instead of adding a history entry: "back"
  // would bring back the filter the user just cleared.
  const patchSearch = useCallback(
    (patch: Pick<RuleSearch, 'rule_set' | 'target' | 'targetKind' | 'device'>) => {
      void navigate({
        to: '.',
        search: (previous) => ({ ...previous, ...patch }),
        replace: true,
      });
    },
    [navigate]
  );

  const setRuleSet = useCallback(
    (next: RuleSetFilter) => {
      patchSearch({ rule_set: next ?? undefined });
    },
    [patchSearch]
  );

  const setTarget = useCallback(
    (next: RuleTargetFilter) => {
      const nextTarget = toTargetParam(next);
      patchSearch({ target: nextTarget, targetKind: nextTarget === undefined ? undefined : targetKind });
    },
    [patchSearch, targetKind]
  );

  const setDevice = useCallback(
    (next: RuleDeviceFilter) => {
      patchSearch({ device: toDeviceParam(next) });
    },
    [patchSearch]
  );

  const reset = useCallback(() => {
    setQuery('');

    if (ruleSet !== null || target.length > 0 || targetKind !== undefined || device.length > 0) {
      patchSearch({ rule_set: undefined, target: undefined, targetKind: undefined, device: undefined });
    }
  }, [device, patchSearch, ruleSet, target, targetKind]);

  const outboundOnly = targetKind === RULE_TARGET.Outbound && target.length > 0;
  const scopedRules = useMemo(
    () => (outboundOnly ? rules.filter((rule) => rule.targetKind === RULE_TARGET.Outbound) : rules),
    [outboundOnly, rules]
  );
  const unselectedByTarget = useMemo(
    () => filterRules(scopedRules, query, [], ruleSet, { selected: device, devices: deviceOptions }),
    [device, deviceOptions, query, ruleSet, scopedRules]
  );
  const targets = useMemo(() => toTargetGroups(scopedRules, unselectedByTarget), [scopedRules, unselectedByTarget]);
  const unselectedByDevice = useMemo(
    () => filterRules(scopedRules, query, target, ruleSet, { selected: [], devices: deviceOptions }),
    [deviceOptions, query, ruleSet, scopedRules, target]
  );
  const devices = useMemo(() => toDeviceGroups(deviceOptions, unselectedByDevice), [deviceOptions, unselectedByDevice]);
  const shown = useMemo(() => filterRules(unselectedByTarget, '', target), [unselectedByTarget, target]);

  const devicesState = toDevicesState(deviceQuery.isPending, deviceQuery.isError);

  return {
    query,
    setQuery,
    target,
    outboundOnly,
    setTarget,
    device,
    setDevice,
    ruleSet,
    setRuleSet,
    reset,
    targets,
    devices,
    devicesState,
    rules: shown,
  };
}
