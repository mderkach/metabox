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
      "type": "tuic",
      // tuic node comment
      "tag": "tuic-main",
      "server": "tuic.example.com",
      "server_port": 443,
      "uuid": "01234567-89ab-4cde-8123-456789abcdef",
      "password": "secret",
      "heartbeat": "10s",
      "tls": { "enabled": true, "server_name": "tuic.example.com" }
    },
    {
      "type": "naive",
      // naive node comment
      "tag": "naive-main",
      "server": "naive.example.com",
      "server_port": 443,
      "username": "alice",
      "password": "secret",
      "extra_headers": { "X-Test": "1" },
      "udp_over_tcp": true,
      "tls": { "enabled": true, "server_name": "naive.example.com" }
    }
  ]
}`;

const TUIC_PATH: JSONPath = ['outbounds', 0];
const NAIVE_PATH: JSONPath = ['outbounds', 1];

function OutboundFromStore({ path, builtTags }: { path: JSONPath; builtTags: readonly string[] | null }) {
  const text = useConfigCurrent();
  const node = useMemo(() => (text === null ? undefined : findValue(text, path)), [text, path]);

  return isRecord(node) ? (
    <ConfigNodeForm registry={NODE_REGISTRY.Outbound} path={path} node={node} builtTags={builtTags} />
  ) : null;
}

describe('guided TUIC and Naive outbound forms', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(CONFIG);
  });

  it('preserves TUIC comments and advanced fields across Form edits', async () => {
    const user = userEvent.setup();
    render(<OutboundFromStore path={TUIC_PATH} builtTags={['with_quic']} />);

    expect(screen.queryByText(/with_quic/)).not.toBeInTheDocument();

    const port = screen.getByRole('spinbutton', { name: 'Порт' });

    await user.clear(port);
    await user.type(port, '8443');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? '').toContain('"server_port": 8443');
    });

    const next = ConfigDocumentState.getState().draft ?? '';

    expect(next).toContain('// tuic node comment');
    expect(next).toContain('"heartbeat": "10s"');
  });

  it('shows the with_naive_outbound build-tag warning dynamically and preserves Naive comments and fields', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<OutboundFromStore path={NAIVE_PATH} builtTags={['with_quic']} />);

    expect(screen.getByText('Недоступно в этой сборке ядра (with_naive_outbound)')).toBeInTheDocument();

    rerender(<OutboundFromStore path={NAIVE_PATH} builtTags={['with_quic', 'with_naive_outbound']} />);

    expect(screen.queryByText('Недоступно в этой сборке ядра (with_naive_outbound)')).not.toBeInTheDocument();

    const port = screen.getByRole('spinbutton', { name: 'Порт' });

    await user.clear(port);
    await user.type(port, '9443');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? '').toContain('"server_port": 9443');
    });

    const next = ConfigDocumentState.getState().draft ?? '';

    expect(next).toContain('// naive node comment');
    expect(next).toContain('"extra_headers": { "X-Test": "1" }');
    expect(next).toContain('"udp_over_tcp": true');
  });
});
