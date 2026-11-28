import {
  CONNECTION_RULE_MATCH,
  connectionDestinationOf,
  connectionOutboundOf,
  connectionRuleMatch,
  connectionVolume,
  type ConnectionRow,
} from '@entities/Connection';

import type { OverviewFallback } from './Overview.outbounds';

const DEVICE_LIMIT = 5;
const DESTINATION_LIMIT = 6;

export interface OverviewOpenDevice {
  key: string;
  connections: number;
  volume: number;
}

export interface OverviewOpenDestination {
  key: string;
  sources: ReadonlySet<string>;
  volume: number;
}

function byVolume(left: { key: string; volume: number }, right: { key: string; volume: number }): number {
  return right.volume - left.volume || left.key.localeCompare(right.key);
}

export function toOverviewOpenConnections(
  connections: readonly ConnectionRow[],
  fallback: OverviewFallback | null | undefined
) {
  const devices = new Map<string, OverviewOpenDevice>();
  const destinations = new Map<string, { key: string; sources: Set<string>; volume: number }>();
  const catchAll = fallback?.rule?.target;

  for (const connection of connections) {
    const { source } = connection;
    const volume = connectionVolume(connection);
    const device = devices.get(source) ?? { key: source, connections: 0, volume: 0 };
    device.connections += 1;
    device.volume += volume;
    devices.set(source, device);

    if (
      fallback == null ||
      connectionRuleMatch(connection, connectionOutboundOf(connection), catchAll) !== CONNECTION_RULE_MATCH.Default
    ) {
      continue;
    }

    const key = connectionDestinationOf(connection);
    const destination = destinations.get(key) ?? { key, sources: new Set<string>(), volume: 0 };
    destination.sources.add(source);
    destination.volume += volume;
    destinations.set(key, destination);
  }

  return {
    devices: [...devices.values()].sort(byVolume).slice(0, DEVICE_LIMIT),
    moreDevices: Math.max(0, devices.size - DEVICE_LIMIT),
    destinations: [...destinations.values()].sort(byVolume).slice(0, DESTINATION_LIMIT),
  };
}
