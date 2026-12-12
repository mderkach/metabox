import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { server } from '@test/server';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import { ACCESS_ENDPOINT } from '@entities/Access';
import {
  PANEL_ACCESS_CUSTOM_TLS_FIXTURE,
  PANEL_ACCESS_FIXTURE,
  PANEL_ACCESS_PLAIN_DRIFT_FIXTURE,
} from '@entities/Access/__tests__/Access.fixture';
import { createAccessHandlers } from '@entities/Access/__tests__/Access.handlers';

import { AccessStatusSection } from '../ui/AccessStatusSection';

function renderAccess(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('AccessStatusSection', () => {
  it('renders daemon CA details, SHA-256 fingerprint, and /metabox-ca.crt link separately from saved UCI settings', async () => {
    server.use(...createAccessHandlers(PANEL_ACCESS_FIXTURE));

    renderAccess(<AccessStatusSection />);

    expect(screen.getByRole('heading', { level: 3, name: 'Адреса и HTTPS' })).toBeInTheDocument();
    expect(await screen.findByText('192.168.1.1:8088')).toBeInTheDocument();
    expect(screen.getByText('Включён — корневой сертификат демона')).toBeInTheDocument();
    expect(screen.getByText(PANEL_ACCESS_FIXTURE.observed.tls.ca_sha256!)).toBeInTheDocument();

    const downloadLink = screen.getByRole('link', { name: /\/metabox-ca\.crt/ });
    expect(downloadLink).toHaveAttribute('href', '/metabox-ca.crt');
    expect(downloadLink).toHaveAttribute('download', '');
    expect(screen.getByText(/listen_interface/)).toBeInTheDocument();
  });

  it('shows wildcard warning, startup bind failure, extra allowed origin, plain HTTP note, and pending drift banner', async () => {
    server.use(...createAccessHandlers(PANEL_ACCESS_PLAIN_DRIFT_FIXTURE));

    renderAccess(<AccessStatusSection />);

    expect(await screen.findByText('0.0.0.0:8088')).toBeInTheDocument();
    expect(screen.getByText('[fd00::1]:8088')).toBeInTheDocument();
    expect(screen.getByText(/192\.168\.2\.1:8088/)).toBeInTheDocument();
    expect(screen.getByText(/0\.0\.0\.0 или ::/)).toBeInTheDocument();
    expect(screen.getByText(/panel-dev\.internal\.example\.test:5173/)).toBeInTheDocument();
    expect(screen.getByText('Выключен — обычный HTTP')).toBeInTheDocument();
    expect(screen.getByText(/Требуется перезапуск/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /\/metabox-ca\.crt/ })).not.toBeInTheDocument();
  });

  it('shows custom certificate metadata without /metabox-ca.crt or CA fingerprint', async () => {
    server.use(...createAccessHandlers(PANEL_ACCESS_CUSTOM_TLS_FIXTURE));

    renderAccess(<AccessStatusSection />);

    expect(await screen.findByText('Включён — собственный сертификат')).toBeInTheDocument();
    expect(screen.getByText('192.168.1.1, router.local')).toBeInTheDocument();
    expect(screen.getByText(/listen_addr/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /\/metabox-ca\.crt/ })).not.toBeInTheDocument();
  });

  it('keeps live observations visible when UCI is invalid, unavailable, or read_failed with retry', async () => {
    let attempts = 0;
    server.use(
      http.get(ACCESS_ENDPOINT.state(), () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({
            ...PANEL_ACCESS_FIXTURE,
            configured: { status: 'read_failed' },
            drift: [],
          });
        }
        return HttpResponse.json({
          ...PANEL_ACCESS_FIXTURE,
          configured: {
            status: 'invalid',
            listen_mode: 'interfaces',
            listen_interfaces: ['lan'],
            invalid_fields: ['https', 'listen_port'],
          },
          drift: [],
        });
      })
    );

    const user = userEvent.setup();
    renderAccess(<AccessStatusSection />);

    expect(await screen.findByText('192.168.1.1:8088')).toBeInTheDocument();
    expect(screen.getByText(/Не удалось прочитать metabox\.main из UCI/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText(/Некорректные значения в metabox\.main: https, listen_port/)).toBeInTheDocument();
  });

  it('shows platform flags note when UCI is unavailable', async () => {
    server.use(
      ...createAccessHandlers({
        ...PANEL_ACCESS_FIXTURE,
        configured: { status: 'unavailable' },
        drift: [],
      })
    );

    renderAccess(<AccessStatusSection />);

    expect(await screen.findByText(/OpenWrt UCI не используется/)).toBeInTheDocument();
    expect(screen.getByText(/-https-cert/)).toBeInTheDocument();
  });

  it('hides cleanly when an older daemon returns 404 not_found', async () => {
    server.use(
      http.get(ACCESS_ENDPOINT.state(), () =>
        HttpResponse.json({ code: 'not_found', message: 'not found' }, { status: 404 })
      )
    );

    const { container } = renderAccess(<AccessStatusSection />);

    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });

  it('renders QueryFailure on non-404 errors', async () => {
    server.use(
      http.get(ACCESS_ENDPOINT.state(), () => HttpResponse.json({ code: 'internal', message: 'boom' }, { status: 500 }))
    );

    renderAccess(<AccessStatusSection />);

    expect(await screen.findByText('Не удалось загрузить адреса и статус HTTPS панели')).toBeInTheDocument();
  });
});
