export interface DataplaneNetwork {
  name: string;
  device: string;
  baseDevice: string;
  aliases: readonly string[];
  active: boolean;
  role: 'local' | 'uplink' | 'unknown';
}

export interface DataplaneNetworkChoice extends DataplaneNetwork {
  key: string;
  unavailableReason: 'unknown' | 'inactive' | 'unresolved' | 'missing' | null;
}

function unavailableReason(network: DataplaneNetwork): DataplaneNetworkChoice['unavailableReason'] {
  if (network.role !== 'local') return 'unknown';
  if (network.device === '') return 'unresolved';
  if (!network.active) return 'inactive';
  return null;
}

/** Saved values remain removable even when discovery cannot offer them as a new choice. */
export function toDataplaneNetworkChoices(
  networks: readonly DataplaneNetwork[],
  saved: readonly string[]
): DataplaneNetworkChoice[] {
  const choices = new Map<string, DataplaneNetworkChoice>();
  const excludedDevices = new Set(
    networks.filter((network) => network.role === 'uplink' || network.device === 'lo').map((network) => network.device)
  );

  for (const network of networks) {
    if (
      network.role === 'uplink' ||
      network.device === 'lo' ||
      (network.device !== '' && excludedDevices.has(network.device))
    )
      continue;

    const key = network.device === '' ? `unresolved:${network.name}` : network.device;
    const previous = choices.get(key);
    if (previous === undefined) {
      choices.set(key, { ...network, key, unavailableReason: unavailableReason(network) });
      continue;
    }

    const merged = {
      ...previous,
      aliases: [...new Set([...previous.aliases, network.name, ...network.aliases])].filter(
        (name) => name !== previous.name
      ),
      active: previous.active && network.active,
      role: previous.role === network.role ? previous.role : ('unknown' as const),
    };
    choices.set(key, { ...merged, unavailableReason: unavailableReason(merged) });
  }

  for (const device of saved) {
    if (choices.has(device)) continue;
    choices.set(device, {
      key: device,
      name: device,
      device,
      baseDevice: '',
      aliases: [],
      active: false,
      role: 'unknown',
      unavailableReason: 'missing',
    });
  }

  return [...choices.values()];
}
