import { NODE_REGISTRY, nodePreset, VLESS_XHTTP_SCHEMA, type NodeRegistry } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';
import { FIELD_KIND } from '@shared/lib/schemaShape';

import {
  NODE_OVERRIDE_ERROR,
  nodeOverrideOf,
  readField,
  type NodeOverride,
  type NodeOverrideIssue,
} from './ConfigNodeForm.overrides';

const NODE_TYPE = 'vless';
const TRANSPORT = 'xhttp';
// The decoder rejects omitted padding before the transport can use its runtime default.
const XHTTP_PADDING = '100-1000';
const XHTTP_MODES = ['auto', 'packet-up', 'stream-up', 'stream-one'];
export const HAS_VLESS_XHTTP_FORM = VLESS_XHTTP_SCHEMA !== null;

export const VLESS_XHTTP_GROUPS = [
  { label: 'connection', fields: ['tag', 'server', 'server_port', 'uuid'] },
  { label: 'reality', fields: ['tls.server_name', 'tls.reality.public_key', 'tls.reality.short_id'] },
  { label: 'xhttp', fields: ['transport.path'] },
] as const;

export const VLESS_XHTTP_ADVANCED = ['transport.host', 'transport.mode', 'transport.download', 'tls.utls.fingerprint'];

const PRESET_FLAGS = ['tls.enabled', 'tls.reality.enabled', 'tls.utls.enabled'];
const VLESS_REQUIRED = ['server', 'server_port', 'uuid', 'tls.server_name', 'tls.reality.public_key'];
const vless = nodeOverrideOf(NODE_REGISTRY.Outbound, NODE_TYPE);

export function isVlessRealityXhttp(registry: NodeRegistry, node: Readonly<Record<string, unknown>>): boolean {
  return (
    registry === NODE_REGISTRY.Outbound &&
    node.type === NODE_TYPE &&
    readField(node, 'tls.enabled') === true &&
    readField(node, 'tls.reality.enabled') === true &&
    readField(node, 'transport.type') === TRANSPORT
  );
}

export function vlessRealityXhttpPreset() {
  return {
    ...nodePreset(NODE_REGISTRY.Outbound, NODE_TYPE, ''),
    transport: { type: TRANSPORT, x_padding_bytes: XHTTP_PADDING },
  };
}

export function withVlessXhttpDefaults(node: Record<string, unknown>): Record<string, unknown> {
  const { transport } = node;

  if (!isRecord(transport)) return node;

  const { download } = transport;
  const padding = { x_padding_bytes: XHTTP_PADDING };

  return {
    ...node,
    transport: {
      ...padding,
      ...transport,
      ...(isRecord(download) ? { download: { ...padding, ...download } } : {}),
    },
  };
}

function isPositivePadding(value: unknown): boolean {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0;

  if (typeof value === 'string' && /^\+?\d+(?:-\+?\d+)?$/.test(value)) {
    const [start, end = start] = value.split('-');
    const from = Number(start);
    const to = Number(end);

    return isPositivePadding(from) && isPositivePadding(to) && from <= to;
  }

  return (
    isRecord(value) &&
    typeof value.from === 'number' &&
    typeof value.to === 'number' &&
    isPositivePadding(value.from) &&
    isPositivePadding(value.to) &&
    value.from <= value.to
  );
}

export function vlessXhttpOverride(creating: boolean): NodeOverride {
  return {
    primary: [
      ...VLESS_XHTTP_GROUPS.flatMap(({ fields }) => [...fields]),
      ...VLESS_XHTTP_ADVANCED,
      ...(creating ? PRESET_FLAGS : []),
    ],
    showPrimary: (name) => !PRESET_FLAGS.includes(name),
    widgets: { ...vless?.widgets, 'transport.mode': { kind: FIELD_KIND.Enum, options: XHTTP_MODES } },
    required: creating ? [] : VLESS_REQUIRED,
    refine: (node, before) => {
      const inherited = vless?.refine?.(node, before) ?? [];
      const issues: NodeOverrideIssue[] = [...inherited];

      if (creating) {
        for (const name of ['tag', ...VLESS_REQUIRED]) {
          const value = readField(node, name);

          if (value === undefined || (typeof value === 'string' && value.trim() === '')) {
            issues.push({ name, code: NODE_OVERRIDE_ERROR.Required });
          }
        }
      }

      const port = readField(node, 'server_port');

      if (port === 0 && (creating || readField(before, 'server_port') !== port)) {
        issues.push({ name: 'server_port', code: NODE_OVERRIDE_ERROR.ServerPort });
      }

      const mode = readField(node, 'transport.mode');
      const download = readField(node, 'transport.download');

      if (
        mode === 'stream-one' &&
        download !== undefined &&
        (creating ||
          readField(before, 'transport.mode') !== mode ||
          JSON.stringify(readField(before, 'transport.download')) !== JSON.stringify(download))
      ) {
        issues.push({ name: 'transport.mode', code: NODE_OVERRIDE_ERROR.XhttpDownloadConflict });
      }

      const paddingFields = ['transport.x_padding_bytes'];
      if (download !== undefined) paddingFields.push('transport.download.x_padding_bytes');

      for (const name of paddingFields) {
        const value = readField(node, name);
        const previous = readField(before, name);
        const edited = JSON.stringify(value) !== JSON.stringify(previous);

        if ((creating ? value !== undefined : edited) && !isPositivePadding(value)) {
          issues.push({ name, code: NODE_OVERRIDE_ERROR.XhttpPadding });
        }
      }

      return issues;
    },
  };
}
