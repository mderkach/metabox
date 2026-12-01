import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentStore, readRules } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { Dialog } from '@shared/ui';

import { RuleCustomAddDialog } from '../ui/RuleCustomAddDialog';

const TEXT = JSON.stringify({
  outbounds: [{ type: 'direct', tag: 'home' }],
  route: { rules: [{ domain_suffix: 'example.org', outbound: 'home' }] },
});

describe('RuleCustomAddDialog', () => {
  afterEach(() => {
    ConfigDocumentStore.getState().reset();
  });

  it('previews the actual position and refuses to overwrite a changed shared draft', async () => {
    const user = userEvent.setup();
    const onAdded = vi.fn<() => void>();
    ConfigDocumentStore.getState().load(TEXT);
    renderWithQuery(
      <Dialog open>
        <RuleCustomAddDialog text={TEXT} changed={false} onAdded={onAdded} />
      </Dialog>
    );
    await user.type(screen.getByRole('textbox', { name: 'Домен или IP-адрес' }), 'video.example.org');
    expect(screen.getByRole('status')).toHaveTextContent('Новое правило 1 · Все устройства → home');
    expect(screen.getByRole('status')).toHaveTextContent('Общее правило 1 переместится на позицию 2');
    ConfigDocumentStore.getState().edit(['log', 'level'], 'warn');
    const concurrent = ConfigDocumentStore.getState().draft;

    await user.click(screen.getByRole('button', { name: 'Добавить в черновик' }));

    expect(screen.getByRole('status')).toHaveTextContent('Черновик или конфигурация на устройстве изменились');
    expect(ConfigDocumentStore.getState().draft).toBe(concurrent);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('preselects a device, warns on dynamic leases, and stages into draft without applying', async () => {
    const user = userEvent.setup();
    const onAdded = vi.fn<() => void>();
    const onApplyRequest = vi.fn<() => void>();
    const subnetText = JSON.stringify({
      outbounds: [{ type: 'direct', tag: 'home' }],
      route: { rules: [{ source_ip_cidr: ['192.168.1.0/24'], outbound: 'home' }] },
    });
    server.use(...createDeviceHandlers());
    ConfigDocumentStore.getState().load(subnetText);

    renderWithQuery(
      <Dialog open>
        <RuleCustomAddDialog text={subnetText} initialDevice='aa:bb:cc:00:01:04' changed={false} onAdded={onAdded} />
      </Dialog>
    );

    await waitFor(() => {
      expect(screen.getByText(/Адрес устройства может меняться/)).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Новое правило 1 · iphone-guest · 192.168.1.120 → home');

    await user.click(screen.getByRole('button', { name: 'Добавить в черновик' }));

    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(onApplyRequest).not.toHaveBeenCalled();
    expect(readRules(ConfigDocumentStore.getState().draft ?? '')[0]).toEqual({
      source_ip_cidr: ['192.168.1.120'],
      action: 'route',
      outbound: 'home',
    });
  });
});
