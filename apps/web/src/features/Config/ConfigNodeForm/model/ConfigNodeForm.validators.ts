/** Shadowsocks cipher methods supported by the pinned fork (`option.ShadowsocksOutboundOptions`). */
export const SHADOWSOCKS_METHODS = [
  '2022-blake3-aes-128-gcm',
  '2022-blake3-aes-256-gcm',
  '2022-blake3-chacha20-poly1305',
  'aes-128-gcm',
  'aes-192-gcm',
  'aes-256-gcm',
  'chacha20-ietf-poly1305',
  'xchacha20-ietf-poly1305',
  'none',
  'aes-128-ctr',
  'aes-192-ctr',
  'aes-256-ctr',
  'aes-128-cfb',
  'aes-192-cfb',
  'aes-256-cfb',
  'rc4-md5',
  'chacha20-ietf',
  'xchacha20',
] as const;

/** SIP003 plugins supported by `transport/sip003`. */
export const SHADOWSOCKS_PLUGINS = ['', 'obfs-local', 'v2ray-plugin'] as const;

/** Hysteria2 BBR congestion profiles. */
export const HYSTERIA2_BBR_PROFILES = ['', 'standard', 'conservative', 'aggressive'] as const;

/** TUN TCP/IP stacks (`option.TunInboundOptions.Stack`). */
export const TUN_STACKS = ['', 'mixed', 'system', 'gvisor'] as const;

/** TUN DNS handling modes (`option.TunInboundOptions.DNSMode`). */
export const TUN_DNS_MODES = ['', 'disabled', 'native', 'hijack'] as const;

/** TUIC QUIC congestion control algorithms (`option.TUICOutboundOptions.CongestionControl`). */
export const TUIC_CONGESTION_CONTROLS = ['', 'cubic', 'bbr', 'new_reno'] as const;

/** TUIC UDP relay modes (`option.TUICOutboundOptions.UDPRelayMode`). */
export const TUIC_UDP_RELAY_MODES = ['', 'native', 'quic'] as const;

/** Naive QUIC congestion control algorithms (`option.NaiveOutboundOptions.QUICCongestionControl`). */
export const NAIVE_QUIC_CONGESTION_CONTROLS = ['', 'bbr', 'bbr2', 'cubic', 'reno'] as const;

/** VMess cipher methods (`option.VMessOutboundOptions.Security`). */
export const VMESS_SECURITIES = [
  '',
  'auto',
  'aes-128-gcm',
  'chacha20-poly1305',
  'none',
  'zero',
  'aes-128-cfb',
] as const;

/** VMess/VLESS UDP packet encodings. */
export const V2RAY_PACKET_ENCODINGS = ['', 'packetaddr', 'xudp'] as const;

/** Guided V2Ray transports for VMess. */
export const VMESS_TRANSPORTS = ['tcp', 'ws', 'grpc', 'http', 'httpupgrade'] as const;

/** Guided non-XHTTP V2Ray transports for VLESS. */
export const VLESS_GUIDED_TRANSPORTS = ['tcp', 'ws', 'grpc', 'httpupgrade'] as const;

export const SS2022_KEY_BYTES_128 = 16;
export const SS2022_KEY_BYTES_256 = 32;

const BASE64_QUANTUM = 4;
const WIREGUARD_KEY_LENGTH = 44;
const WIREGUARD_KEY_BYTES = 32;
const MAX_PORT = 65535;
const IPV4_OCTETS = 4;
const IPV4_MAX_OCTET = 255;
const IPV6_GROUPS = 8;
const IPV6_SPLIT_PARTS = 2;
const IPV4_MAX_PREFIX = 32;
const IPV6_MAX_PREFIX = 128;

const BASE64_STANDARD = /^[A-Za-z0-9+/]+={0,2}$/;

function toListEntries(value: unknown): readonly unknown[] | null {
  if (typeof value === 'string') return [value];

  return Array.isArray(value) ? value : null;
}

/** Decodes a standard base64 string and returns its exact byte length, or `null` if invalid. */
export function base64ByteLength(value: string): number | null {
  if (value.length === 0 || value.length % BASE64_QUANTUM !== 0 || !BASE64_STANDARD.test(value)) {
    return null;
  }

  try {
    const decoded = atob(value);

    // Re-encoding catches non-canonical trailing bits that Go's StdEncoding rejects.
    if (btoa(decoded) !== value) {
      return null;
    }

    return decoded.length;
  } catch {
    return null;
  }
}

/** Required key byte length for Shadowsocks 2022 AEAD methods; `null` for classic/none ciphers. */
export function shadowsocks2022KeyBytes(
  method: unknown
): typeof SS2022_KEY_BYTES_128 | typeof SS2022_KEY_BYTES_256 | null {
  if (method === '2022-blake3-aes-128-gcm') return SS2022_KEY_BYTES_128;

  if (method === '2022-blake3-aes-256-gcm' || method === '2022-blake3-chacha20-poly1305') {
    return SS2022_KEY_BYTES_256;
  }

  return null;
}

/** Validates a WireGuard 32-byte standard base64 key (44 characters). */
export function isValidWireguardKey(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length === WIREGUARD_KEY_LENGTH &&
    base64ByteLength(value) === WIREGUARD_KEY_BYTES
  );
}

const PORT_NUMBER = /^\d{1,5}$/;
const PORT_RANGE = /^(\d{1,5}):(\d{1,5})$/;

function isPortInRange(raw: string): boolean {
  if (!PORT_NUMBER.test(raw)) return false;

  const num = Number(raw);

  return num >= 1 && num <= MAX_PORT;
}

/** Validates one Hysteria2 `server_ports` entry: `"port"` or `"start:end"` with `1 <= start <= end <= 65535`. */
export function isValidHysteria2ServerPortEntry(entry: string): boolean {
  const trimmed = entry.trim();

  if (isPortInRange(trimmed)) return true;

  const match = PORT_RANGE.exec(trimmed);

  if (match === null) return false;

  const start = Number(match[1]);
  const end = Number(match[2]);

  return start >= 1 && end <= MAX_PORT && start <= end;
}

/** Validates Hysteria2 `server_ports` (string or non-empty string array). */
export function isValidHysteria2ServerPorts(value: unknown): boolean {
  const entries = toListEntries(value);

  return (
    entries !== null &&
    entries.length > 0 &&
    entries.every((item) => typeof item === 'string' && isValidHysteria2ServerPortEntry(item))
  );
}

const IPV4_OCTET = /^(?:0|[1-9]\d{0,2})$/;

function isValidIpv4(ip: string): boolean {
  const parts = ip.split('.');

  return parts.length === IPV4_OCTETS && parts.every((part) => IPV4_OCTET.test(part) && Number(part) <= IPV4_MAX_OCTET);
}

const IPV6_HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;

function isValidIpv6(ip: string): boolean {
  if (!ip.includes(':')) return false;

  const halves = ip.split('::');

  if (halves.length > IPV6_SPLIT_PARTS) return false;

  const left = halves[0] === '' ? [] : halves[0].split(':');
  const right = halves.length === IPV6_SPLIT_PARTS && halves[1] !== '' ? halves[1].split(':') : [];

  if (halves.length === 1 && left.length !== IPV6_GROUPS) return false;

  if (halves.length === IPV6_SPLIT_PARTS && left.length + right.length >= IPV6_GROUPS) return false;

  return [...left, ...right].every((group) => IPV6_HEX_GROUP.test(group));
}

/** Validates an IPv4 or IPv6 CIDR prefix (`netip.ParsePrefix` parity). */
export function isValidCidrPrefix(entry: string): boolean {
  const slash = entry.indexOf('/');

  if (slash <= 0 || slash !== entry.lastIndexOf('/')) return false;

  const addr = entry.slice(0, slash);
  const bitsText = entry.slice(slash + 1);

  if (!/^(?:0|[1-9]\d{0,2})$/.test(bitsText)) return false;

  const bits = Number(bitsText);

  if (isValidIpv4(addr)) return bits >= 0 && bits <= IPV4_MAX_PREFIX;

  if (isValidIpv6(addr)) return bits >= 0 && bits <= IPV6_MAX_PREFIX;

  return false;
}

/** Validates a WireGuard CIDR list (single string or non-empty array of strings). */
export function isValidCidrList(value: unknown): boolean {
  const entries = toListEntries(value);

  return (
    entries !== null &&
    entries.length > 0 &&
    entries.every((item) => typeof item === 'string' && isValidCidrPrefix(item.trim()))
  );
}

const UUID_HYPHENATED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_COMPACT = /^[0-9a-f]{32}$/i;

/** Validates a standard UUID (36-char hyphenated or 32-hex) matching `gofrs/uuid.FromString`. */
export function isValidUuid(value: unknown): boolean {
  if (typeof value !== 'string') return false;

  const trimmed = value.trim();

  return UUID_HYPHENATED.test(trimmed) || UUID_COMPACT.test(trimmed);
}

/** Classifies a mixed inbound `listen` address for exposure guidance. */
export function listenBindScope(listen: unknown): 'loopback' | 'network' | 'unset' {
  if (typeof listen !== 'string' || listen.trim() === '') return 'unset';

  const normalized = listen.trim().toLowerCase();

  if (normalized === '127.0.0.1' || normalized === '::1' || normalized === 'localhost') {
    return 'loopback';
  }

  return 'network';
}
