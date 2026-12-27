import { renderWithQuery } from '@test/renderWithQuery';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import {
  DELAY_STATE,
  LATENCY_LEVEL,
  type DelayState,
  type OutboundMetadataMap,
  type ProxyGroup,
  type ProxyNode,
  type ServerLatencies,
} from '@entities/Proxy';

import { ProxyGroups } from '../ui/ProxyGroups';

const NO_OP = () => undefined;
const PIXEL_TOLERANCE = 1;
const TWO_COLUMNS = 2;

function makeNode(
  name: string,
  type: string,
  delay: number | null,
  selected = false,
  delayState: DelayState = DELAY_STATE.Fast
): ProxyNode {
  return { name, type, delay, delayState, selected };
}

describe('ProxyGroups mixed-table and tile geometry', () => {
  it('aligns mixed Direct and VLESS delay columns, stretches 2-card selector tiles equally, and renders shared-server URLTest tables', async () => {
    await page.viewport(1440, 900);

    const sharedServer = makeNode('sub-de/frankfurt-vless', 'VLESS', 162, true);
    const secondServer = makeNode('sub-nl/amsterdam-vless', 'VLESS', 180, false);
    const directNode = makeNode('direct', 'Direct', 174, false);
    const standaloneServer = makeNode('static-nl', 'VLESS', 163, false);

    const groups: ProxyGroup[] = [
      {
        name: 'seattle-fallback',
        type: 'Selector',
        selectable: true,
        now: 'seattle',
        membersKnown: true,
        rawMembers: ['seattle', 'proxy'],
        nodes: [makeNode('seattle', 'URLTest', 547, true, DELAY_STATE.Slow), makeNode('proxy', 'URLTest', 139, false)],
      },
      {
        name: 'proxy',
        type: 'URLTest',
        selectable: false,
        now: sharedServer.name,
        membersKnown: true,
        rawMembers: [sharedServer.name, secondServer.name],
        nodes: [sharedServer, secondServer],
      },
      {
        name: 'proxy-ger',
        type: 'URLTest',
        selectable: false,
        now: sharedServer.name,
        membersKnown: true,
        rawMembers: [sharedServer.name, secondServer.name],
        nodes: [sharedServer, secondServer],
      },
    ];

    const metadata: OutboundMetadataMap = new Map([
      ['seattle', { label: 'USA' }],
      [sharedServer.name, { label: 'GER', normMs: 160 }],
      [standaloneServer.name, { label: 'NL [static]', normMs: 145 }],
    ]);

    const latencies: ServerLatencies = new Map([
      [
        sharedServer.name,
        {
          current: { at: '2026-11-22T17:01:00Z', delayMS: 162 },
          usualMS: 160,
          computedUsualMS: 160,
          origin: 'manual',
          recent: [],
          hourly: [],
          level: LATENCY_LEVEL.WithinNorm,
        },
      ],
      [
        standaloneServer.name,
        {
          current: { at: '2026-11-22T17:01:00Z', delayMS: 163 },
          usualMS: 145,
          computedUsualMS: 145,
          origin: 'manual',
          recent: [],
          hourly: [],
          level: LATENCY_LEVEL.WithinNorm,
        },
      ],
    ]);

    renderWithQuery(
      <div className='w-full px-6'>
        <ProxyGroups
          groups={groups}
          nodes={[sharedServer, secondServer, directNode, standaloneServer]}
          onSelected={NO_OP}
          onTested={NO_OP}
          onTestedOutbounds={NO_OP}
          metadata={metadata}
          latencies={latencies}
          onMetadataSaved={NO_OP}
        />
      </div>
    );

    await document.fonts.ready;

    const selectorGroup = screen.getByRole('group', { name: 'seattle-fallback' });
    const labeledCard = within(selectorGroup).getByRole('button', { name: /USA seattle/ });
    const plainCard = within(selectorGroup).getByRole('button', { name: /^proxy,/ });
    const labeledRect = labeledCard.getBoundingClientRect();
    const plainRect = plainCard.getBoundingClientRect();
    expect(Math.abs(labeledRect.top - plainRect.top)).toBeLessThanOrEqual(PIXEL_TOLERANCE);
    expect(Math.abs(labeledRect.height - plainRect.height)).toBeLessThanOrEqual(PIXEL_TOLERANCE);
    const selectorList = within(selectorGroup).getByRole('list');
    const resolvedTracks = getComputedStyle(selectorList).gridTemplateColumns.trim().split(/\s+/);
    expect(resolvedTracks).toHaveLength(TWO_COLUMNS);

    const sharedGroup = screen.getByRole('group', { name: 'proxy-ger' });
    expect(within(sharedGroup).getByRole('textbox', { name: `Норма задержки: ${sharedServer.name}` })).toBeVisible();

    const directDelay = screen.getByText('174 мс', { selector: 'data' });
    const serverDelay = screen.getByText('163 мс', { selector: 'data' });
    const directRight = directDelay.getBoundingClientRect().right;
    const serverRight = serverDelay.getBoundingClientRect().right;
    expect(Math.abs(directRight - serverRight)).toBeLessThanOrEqual(PIXEL_TOLERANCE);
  });
});
