import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ConfigDocumentState, findValue, NODE_REGISTRY, useConfigCurrent } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { ConfigNodeForm } from '../ui/ConfigNodeForm';

const CONFIG = `{
  "outbounds": [
    {
      "type": "vmess",
      // legacy vmess node
      "tag": "vmess-ws",
      "server": "vmess.example.com",
      "server_port": 443,
      "uuid": "01234567-89ab-4cde-8123-456789abcdef",
      "alter_id": 16,
      "tls": { "enabled": true, "server_name": "vmess.example.com" },
      "transport": {
        "type": "ws",
        "path": "/ws",
        "headers": { "Host": "cdn.example.com" },
        "max_early_data": 2048
      }
    }
  ]
}`;

const VMESS_PATH: JSONPath = ['outbounds', 0];

function VmessFromStore() {
  const text = useConfigCurrent();
  const node = useMemo(() => (text === null ? undefined : findValue(text, VMESS_PATH)), [text]);

  return isRecord(node) ? <ConfigNodeForm registry={NODE_REGISTRY.Outbound} path={VMESS_PATH} node={node} /> : null;
}

describe('guided VMess outbound form', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(CONFIG);
  });

  it('preserves comments, positive alter_id, and WebSocket early-data across Form edits', async () => {
    const user = userEvent.setup();
    render(<VmessFromStore />);

    const port = screen.getByRole('spinbutton', { name: 'Порт' });

    await user.clear(port);
    await user.type(port, '8443');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? '').toContain('"server_port": 8443');
    });

    const next = ConfigDocumentState.getState().draft ?? '';

    expect(next).toContain('// legacy vmess node');
    expect(next).toContain('"alter_id": 16');
    expect(next).toContain('"max_early_data": 2048');
  });
});
