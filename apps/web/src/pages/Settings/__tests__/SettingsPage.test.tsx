import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { ACCESS_ENDPOINT } from '@entities/Access';
import { createAccessHandlers } from '@entities/Access/__tests__/Access.handlers';
import { createAuthHandlers } from '@entities/Auth/__tests__/Auth.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE, SERVICE_RUNNING_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { createDataplaneMock } from '@entities/Dataplane/__tests__/Dataplane.handlers';
import { createMcpHandlers } from '@entities/Mcp/__tests__/Mcp.handlers';

import { SettingsPage } from '../ui/SettingsPage';

describe('settings screen', () => {
  // Each section is complete on its own, without a dialog or a wizard.
  it('shows access, agents and system as sections of one screen', async () => {
    server.use(
      ...createAccessHandlers(),
      ...createAuthHandlers(),
      ...createMcpHandlers(),
      ...createDataplaneMock().handlers,
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );

    renderWithRouter(() => (
      <SettingsPage
        devicesTo='/devices'
        simpleTo='/config/simple'
        inboundsTo={{ to: '/config/$section', params: { section: 'inbounds' } }}
        routeTo={{ to: '/config/$section', params: { section: 'route' } }}
      />
    ));

    expect(await screen.findByRole('heading', { level: 2, name: 'Доступ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Агенты' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Система' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Новый пароль')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'Адреса и HTTPS' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Включить' })).toBeInTheDocument();
    expect(await screen.findByText('работает')).toBeInTheDocument();
  });

  it('hides the listeners card on 404 not_found without breaking Settings → Access', async () => {
    server.use(
      http.get(ACCESS_ENDPOINT.state(), () =>
        HttpResponse.json({ code: 'not_found', message: 'not found' }, { status: 404 })
      ),
      ...createAuthHandlers(),
      ...createMcpHandlers(),
      ...createDataplaneMock().handlers,
      http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
      http.get(DAEMON_ENDPOINT.service(), () => HttpResponse.json(SERVICE_RUNNING_FIXTURE))
    );

    renderWithRouter(() => (
      <SettingsPage
        devicesTo='/devices'
        simpleTo='/config/simple'
        inboundsTo={{ to: '/config/$section', params: { section: 'inbounds' } }}
        routeTo={{ to: '/config/$section', params: { section: 'route' } }}
      />
    ));

    expect(await screen.findByLabelText('Новый пароль')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Доступ' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: 'Адреса и HTTPS' })).not.toBeInTheDocument();
  });
});
