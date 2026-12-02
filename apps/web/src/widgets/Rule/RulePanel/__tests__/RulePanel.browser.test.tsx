import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentState, readRules } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { toRuleRowsFromNodes } from '@entities/Rule';

import { RulePanel } from '../ui/RulePanel';

const RING_SPREAD_PX = 3;

describe('RulePanel in a real browser', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    worker.use(...createDeviceHandlers());
  });

  it('keeps the editable title focus ring clear of the Rule N subtitle in the light theme', async () => {
    const root = document.documentElement;
    const hadDark = root.classList.contains('dark');
    root.classList.remove('dark');

    try {
      const text = JSON.stringify(
        {
          outbounds: [{ type: 'direct', tag: 'direct' }],
          route: { rules: [{ domain: ['example.com'], outbound: 'direct' }] },
        },
        null,
        2
      );
      ConfigDocumentState.getState().load(text);
      const nodes = readRules(text);
      const row = toRuleRowsFromNodes(nodes)[0];

      const { queryClient } = renderWithRouter(() => (
        <RulePanel
          inline
          rule={row}
          node={nodes[0]}
          recognized={row.recognized}
          outbounds={['direct']}
          ruleSets={[]}
          onClose={vi.fn<() => void>()}
        />
      ));

      const heading = await screen.findByRole('heading', { level: 2, name: 'example.com → direct' });
      const subtitle = screen.getByText('Правило 1');

      heading.focus({ focusVisible: true });

      expect(subtitle.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(
        RING_SPREAD_PX
      );
      await waitFor(() => {
        expect(queryClient.isFetching()).toBe(0);
      });
    } finally {
      root.classList.toggle('dark', hadDark);
    }
  });
});
