import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ConfigDocumentState, findValue, NODE_REGISTRY, useConfigCurrent } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { ConfigNodeForm } from '../ui/ConfigNodeForm';

const TUN_CONFIG = `{
  "inbounds": [
    {
      "type": "tun",
      // custom namespace tunnel
      "tag": "tun-in",
      "address": ["172.19.0.1/30"],
      "mtu": 1500,
      "stack": "mixed",
      "netns": "custom-ns",
      "route_address": ["10.0.0.0/8"]
    }
  ]
}`;

const TUN_PATH: JSONPath = ['inbounds', 0];

function TunNodeFromStore({ builtTags }: { builtTags: readonly string[] | null }) {
  const text = useConfigCurrent();
  const node = useMemo(() => (text === null ? undefined : findValue(text, TUN_PATH)), [text]);

  return isRecord(node) ? (
    <ConfigNodeForm registry={NODE_REGISTRY.Inbound} path={TUN_PATH} node={node} builtTags={builtTags} />
  ) : null;
}

describe('guided TUN inbound form', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TUN_CONFIG);
  });

  it('shows the managed interception distinction callout and preserves comments and untouched fields on edit', async () => {
    const user = userEvent.setup();
    render(<TunNodeFromStore builtTags={['with_gvisor']} />);

    expect(screen.getByText('Отдельно от управляемого перехвата LAN в OpenWrt')).toBeInTheDocument();
    expect(screen.queryByText('нет в сборке: with_gvisor')).not.toBeInTheDocument();

    const mtu = screen.getByRole('spinbutton', { name: 'MTU' });

    expect(mtu).toHaveValue(1500);
    await user.clear(mtu);
    await user.type(mtu, '9000');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft ?? '').toContain('"mtu": 9000');
    });

    const next = ConfigDocumentState.getState().draft ?? '';

    expect(next).toContain('// custom namespace tunnel');
    expect(next).toContain('"netns": "custom-ns"');
    expect(next).toContain('"route_address": ["10.0.0.0/8"]');
  });

  it('shows the with_gvisor option warning dynamically only when the binary lacks with_gvisor', () => {
    const { rerender } = render(<TunNodeFromStore builtTags={['with_quic']} />);

    expect(screen.getByText('нет в сборке: with_gvisor')).toBeInTheDocument();

    rerender(<TunNodeFromStore builtTags={['with_quic', 'with_gvisor']} />);

    expect(screen.queryByText('нет в сборке: with_gvisor')).not.toBeInTheDocument();
  });
});
