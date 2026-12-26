import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE, TRAFFIC_HISTORY_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { toTemperatureTone } from '../lib/Overview.temperature';
import { OverviewReadingsHistory } from '../ui/OverviewReadingsHistory';

describe('toTemperatureTone', () => {
  it.each([
    [41.6, 'text-signal-ok'],
    [74.9, 'text-signal-ok'],
    [75, 'text-signal-warn'],
    [84.9, 'text-signal-warn'],
    [85, 'text-signal-bad'],
    [92, 'text-signal-bad'],
  ])('maps %s °C to %s', (celsius, expected) => {
    expect(toTemperatureTone(celsius)).toBe(expected);
  });
});

describe('OverviewReadingsHistory', () => {
  it.each([
    [41.6, 'text-signal-ok'],
    [75, 'text-signal-warn'],
    [85, 'text-signal-bad'],
  ])('colors the temperature sparkline by current temperature (%s °C -> %s)', async (currentCelsius, expectedTone) => {
    server.use(
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.history(), () =>
        HttpResponse.json({
          ...TRAFFIC_HISTORY_FIXTURE,
          device: [
            { ...TRAFFIC_HISTORY_FIXTURE.device[0], celsius: 40 },
            { ...TRAFFIC_HISTORY_FIXTURE.device[1], celsius: currentCelsius },
          ],
        })
      )
    );

    renderWithQuery(<OverviewReadingsHistory cores={4} />);

    const sparkline = await screen.findByRole('img', { name: 'Температура роутера за всё время работы демона' });
    expect(sparkline).toHaveClass(expectedTone);
  });
});
