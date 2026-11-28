import { renderWithRouter } from '@test/renderWithRouter';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SERVICE_STATUS, type ServiceStatus } from '@entities/Daemon';

import { toStoppedNetworkEffect, toStoppedCause, type StoppedInterceptionObservation } from '../model/Overview.stopped';
import { OverviewStatus } from '../ui/OverviewStatus';
import { OverviewStopped } from '../ui/OverviewStopped';

const cases = [
  {
    service: SERVICE_STATUS.Failed,
    observation: { traffic: 'installed', dns: 'installed', fresh: true, explicitStop: false },
    message: /недоступны внешняя сеть и DNS/,
  },
  {
    service: SERVICE_STATUS.Stopped,
    observation: { traffic: 'removed', dns: 'removed', fresh: true, explicitStop: true },
    message: /могут подключаться напрямую/,
  },
  {
    service: SERVICE_STATUS.Stopped,
    observation: { traffic: 'removed', dns: 'unknown', fresh: true, explicitStop: true },
    message: null,
  },
] satisfies {
  service: ServiceStatus;
  observation: StoppedInterceptionObservation;
  message: RegExp | null;
}[];

describe.each([true, false])('stopped block with a recoverable config: %s', (canRestore) => {
  it.each(cases)(
    'selects the network message independently of recovery for $observation',
    async ({ service, observation, message }) => {
      const recovery = {
        version: { id: 29, canRestore },
        busy: false,
        check: null,
        restore: vi.fn<() => void>(),
        start: vi.fn<() => void>(),
        cause: toStoppedCause(service),
        network: toStoppedNetworkEffect(service, observation),
      };
      renderWithRouter(() => (
        <>
          <OverviewStopped logsTo='/logs' recovery={recovery} />
          <OverviewStatus recovery={recovery} />
        </>
      ));

      const block = within(
        await screen.findByRole('region', { name: /Ядро остановлено. Правила маршрутизации не применяются/ })
      );
      const networkMessage = block.queryByText(/внешняя сеть|DNS|напрямую/);
      expect(networkMessage).toEqual(message === null ? null : block.getByText(message));
      expect(block.queryByRole('button', { name: 'Вернуть версию 29 и запустить' }) !== null).toBe(canRestore);
      const serviceCard = within(screen.getByRole('region', { name: 'Состояние системы' }));
      expect(
        serviceCard.getByRole('button', { name: canRestore ? 'Запустить текущую версию' : 'Запустить' })
      ).toHaveClass(canRestore ? 'border-border' : 'bg-primary');
    }
  );
});
