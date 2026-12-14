import { render, screen, waitFor } from '@testing-library/react';
import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { ConfigDocumentState, findValue, NODE_REGISTRY, useConfigCurrent, type NodeRegistry } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { ConfigNodeForm } from '../ui/ConfigNodeForm';

const TEXT = `{
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    {
      "type": "vmess",
      "tag": "hk-01",
      "server": "a.example",
      "server_port": 443,
      "domain_strategy": "ipv4_only",
    },
  ],
}`;

const VMESS: JSONPath = ['outbounds', 1];

/** The node is read from the store as on the screen: the form sees every text edit. */
function NodeFromStore({ registry, path }: { registry: NodeRegistry; path: JSONPath }) {
  const text = useConfigCurrent();
  const node = useMemo(() => (text === null ? undefined : findValue(text, path)), [text, path]);

  return isRecord(node) ? <ConfigNodeForm registry={registry} path={path} node={node} /> : null;
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

async function pick(trigger: HTMLElement, name: string): Promise<void> {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name }));
}

describe('node form picked with the mouse', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TEXT);
  });

  it('an enum value is chosen from the schema, the empty item clears the key', async () => {
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={VMESS} />);
    await pick(screen.getByRole('combobox', { name: 'Domain strategy' }), 'prefer_ipv4');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'domain_strategy'])).toBe('prefer_ipv4');
    });

    await pick(screen.getByRole('combobox', { name: 'Domain strategy' }), 'не задано');

    await waitFor(() => {
      expect(findValue(draft(), VMESS)).not.toHaveProperty('domain_strategy');
    });
  });

  it('keyboard activation of a replacement action hands focus to the unset control instead of returning to the help trigger', async () => {
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={VMESS} />);

    const helpTrigger = screen.getByRole('button', { name: 'Справка о поле «Domain strategy»' });
    helpTrigger.focus();
    await userEvent.keyboard('{Enter}');

    const action = await screen.findByRole('button', { name: 'Перейти к полю «Domain resolver»' });
    action.focus();
    await userEvent.keyboard('{Enter}');

    const replacementControl = await screen.findByRole('textbox', { name: 'Domain resolver' });

    await waitFor(() => {
      expect(replacementControl).toHaveFocus();
    });
    expect(helpTrigger).not.toHaveFocus();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});
