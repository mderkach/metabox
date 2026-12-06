import type { DataplaneNetworksWire } from '../api/DataplaneNetworks.schema';

export const DATAPLANE_NETWORKS_FIXTURE = {
  networks: [
    { name: 'lan', device: 'br-lan', base_device: 'br-lan', aliases: ['home'], active: true, role: 'local' },
    {
      name: 'guest',
      device: 'br-guest.20',
      base_device: 'br-guest',
      aliases: ['visitors'],
      active: true,
      role: 'local',
    },
    { name: 'guest-alias', device: 'br-guest.20', base_device: 'br-guest', aliases: [], active: true, role: 'local' },
    { name: 'offline', device: 'br-offline', base_device: 'br-offline', aliases: [], active: false, role: 'local' },
    { name: 'unresolved', device: '', base_device: 'br-unresolved', aliases: [], active: true, role: 'local' },
    { name: 'unclassified', device: 'eth2.30', base_device: 'eth2', aliases: [], active: true, role: 'unknown' },
    { name: 'wan', device: 'eth1', base_device: 'eth1', aliases: [], active: true, role: 'uplink' },
    { name: 'loopback', device: 'lo', base_device: 'lo', aliases: [], active: true, role: 'local' },
  ],
} satisfies DataplaneNetworksWire;
