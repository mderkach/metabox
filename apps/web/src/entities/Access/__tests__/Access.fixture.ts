import type { PanelAccessWire } from '../api/Access.schema';

export const PANEL_ACCESS_FIXTURE: PanelAccessWire = {
  observed: {
    listeners: {
      bound: ['192.168.1.1:8088'],
      failed: [],
      wildcard: false,
    },
    restrictions: {
      host_policy: 'ip_and_localhost',
      origin_policy: 'same_host',
    },
    tls: {
      enabled: true,
      source: 'daemon_ca',
      redirect_http: true,
      hosts: ['127.0.0.1', '192.168.1.1', '::1', 'localhost'],
      expires_at: '2028-09-14T12:00:00Z',
      ca_url: '/metabox-ca.crt',
      ca_sha256: '4F:8A:12:9C:33:E1:7B:04:55:D2:6A:9E:10:FC:8B:44:21:7C:A3:5E:90:11:BD:6F:34:E8:09:CA:77:51:2B:8D',
      ca_expires_at: '2036-06-15T12:00:00Z',
    },
  },
  configured: {
    status: 'available',
    listen_mode: 'interfaces',
    listen_interfaces: ['lan'],
    listen_port: 8088,
    https_enabled: true,
    tls_source: 'daemon_ca',
  },
  drift: [],
};

export const PANEL_ACCESS_PLAIN_DRIFT_FIXTURE: PanelAccessWire = {
  observed: {
    listeners: {
      bound: ['0.0.0.0:8088', '[fd00::1]:8088'],
      failed: ['192.168.2.1:8088'],
      wildcard: true,
    },
    restrictions: {
      host_policy: 'ip_and_localhost',
      origin_policy: 'same_host',
      allowed_origin: 'https://panel-dev.internal.example.test:5173',
      allowed_origin_host: 'panel-dev.internal.example.test',
    },
    tls: {
      enabled: false,
      source: 'none',
      redirect_http: false,
    },
  },
  configured: {
    status: 'available',
    listen_mode: 'interfaces',
    listen_interfaces: ['lan', 'guest'],
    listen_port: 8443,
    https_enabled: true,
    tls_source: 'daemon_ca',
  },
  drift: ['listen_port', 'https'],
};

export const PANEL_ACCESS_CUSTOM_TLS_FIXTURE: PanelAccessWire = {
  observed: {
    listeners: {
      bound: ['192.168.1.1:8443'],
      failed: [],
      wildcard: false,
    },
    restrictions: {
      host_policy: 'ip_and_localhost',
      origin_policy: 'same_host',
    },
    tls: {
      enabled: true,
      source: 'custom',
      redirect_http: true,
      hosts: ['192.168.1.1', 'router.local'],
      expires_at: '2027-04-01T00:00:00Z',
    },
  },
  configured: {
    status: 'available',
    listen_mode: 'address',
    listen_address: '192.168.1.1',
    listen_port: 8443,
    https_enabled: true,
    tls_source: 'custom',
  },
  drift: [],
};
