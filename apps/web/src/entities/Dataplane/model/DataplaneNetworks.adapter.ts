import type { DataplaneNetworksWire } from '../api/DataplaneNetworks.schema';
import type { DataplaneNetwork } from './DataplaneNetworks.model';

export function toDataplaneNetworks(wire: DataplaneNetworksWire): DataplaneNetwork[] {
  return wire.networks.map((network) => ({
    name: network.name,
    device: network.device,
    baseDevice: network.base_device,
    aliases: network.aliases,
    active: network.active,
    role: network.role,
  }));
}
