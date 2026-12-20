import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { screen, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { ACCESS_ENDPOINT } from '@entities/Access';

import { AccessStatusSection } from '../ui/AccessStatusSection';

const SHA256_95 = '4F:8A:12:9C:33:E1:7B:04:55:D2:6A:9E:10:FC:8B:44:21:7C:A3:5E:90:11:BD:6F:34:E8:09:CA:77:51:2B:8D';

const STRESS_PAYLOAD = {
  observed: {
    listeners: {
      bound: ['0.0.0.0:8088', '[fd00:1234:5678:9abc::1]:8088', '192.168.1.1:8088'],
      failed: ['192.168.2.1:8088', '[fd00:dead:beef::2]:8088'],
      wildcard: true,
    },
    restrictions: {
      host_policy: 'ip_and_localhost',
      origin_policy: 'same_host',
      allowed_origin: 'https://panel-staging-very-long-hostname.internal.localdomain.example:5173',
      allowed_origin_host: 'panel-staging-very-long-hostname.internal.localdomain.example',
    },
    tls: {
      enabled: true,
      source: 'daemon_ca',
      redirect_http: true,
      hosts: ['127.0.0.1', '192.168.1.1', '::1', 'fd00:1234:5678:9abc::1', 'localhost'],
      expires_at: '2028-09-14T12:00:00Z',
      ca_url: '/metabox-ca.crt',
      ca_sha256: SHA256_95,
      ca_expires_at: '2036-06-15T12:00:00Z',
    },
  },
  configured: {
    status: 'invalid',
    listen_mode: 'interfaces',
    listen_interfaces: ['lan', 'guest', 'iot_vlan_20'],
    listen_port: 8443,
    https_enabled: false,
    tls_source: 'none',
    invalid_fields: ['https_key'],
  },
  drift: ['listen_port', 'https'],
};

describe('AccessStatusSection responsive layout', () => {
  afterEach(async () => {
    document.documentElement.classList.remove('dark');
    document.documentElement.style.fontSize = '';
    await i18next.changeLanguage('ru');
  });

  it.each([
    { width: 1440, height: 1000, zoom: '100%', theme: 'dark', lang: 'en', title: 'Listeners and HTTPS' },
    { width: 375, height: 812, zoom: '100%', theme: 'light', lang: 'ru', title: 'Адреса и HTTPS' },
    { width: 320, height: 640, zoom: '100%', theme: 'dark', lang: 'en', title: 'Listeners and HTTPS' },
    { width: 375, height: 812, zoom: '200%', theme: 'light', lang: 'ru', title: 'Адреса и HTTPS' },
  ] as const)(
    'wraps wildcard, IPv6, bind failures, 95-char SHA-256, drift, and invalid UCI without horizontal overflow at $width px ($zoom, $theme, $lang)',
    async ({ width, height, zoom, theme, lang, title }) => {
      await page.viewport(width, height);
      document.documentElement.classList.toggle('dark', theme === 'dark');
      document.documentElement.style.fontSize = zoom === '100%' ? '' : zoom;
      await i18next.changeLanguage(lang);

      worker.use(http.get(ACCESS_ENDPOINT.state(), () => HttpResponse.json(STRESS_PAYLOAD)));

      renderWithQuery(
        <div className='w-full px-4 py-5 sm:px-6'>
          <AccessStatusSection />
        </div>
      );

      const region = await screen.findByRole('region', { name: title });
      const card = within(region);

      expect(await card.findByText(SHA256_95)).toBeVisible();
      expect(card.getByText('[fd00:1234:5678:9abc::1]:8088')).toBeVisible();
      expect(card.getByText(/https_key/)).toBeVisible();
      expect(region.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    }
  );
});
