import { describe, expect, it } from 'vitest';

import { PanelAccessWireSchema } from '../api/Access.schema';
import { adaptPanelAccess } from '../model/Access.adapter';
import {
  PANEL_ACCESS_CUSTOM_TLS_FIXTURE,
  PANEL_ACCESS_FIXTURE,
  PANEL_ACCESS_PLAIN_DRIFT_FIXTURE,
} from './Access.fixture';

describe('Access wire schema and adapter', () => {
  it('parses and adapts a daemon_ca access payload', () => {
    const wire = PanelAccessWireSchema.parse(PANEL_ACCESS_FIXTURE);
    const adapted = adaptPanelAccess(wire);

    expect(adapted.observed.listeners.bound).toEqual(['192.168.1.1:8088']);
    expect(adapted.observed.tls.source).toBe('daemon_ca');
    expect(adapted.observed.tls.caUrl).toBe('/metabox-ca.crt');
    expect(adapted.observed.tls.caSha256).toBe(PANEL_ACCESS_FIXTURE.observed.tls.ca_sha256);
    expect(adapted.configured.listenMode).toBe('interfaces');
    expect(adapted.configured.listenInterfaces).toEqual(['lan']);
    expect(adapted.drift).toEqual([]);
  });

  it('defaults optional lists to empty arrays on plain HTTP and custom TLS payloads', () => {
    const plain = adaptPanelAccess(PanelAccessWireSchema.parse(PANEL_ACCESS_PLAIN_DRIFT_FIXTURE));
    expect(plain.observed.tls.hosts).toEqual([]);
    expect(plain.observed.restrictions.allowedOriginHost).toBe('panel-dev.internal.example.test');
    expect(plain.drift).toEqual(['listen_port', 'https']);

    const custom = adaptPanelAccess(PanelAccessWireSchema.parse(PANEL_ACCESS_CUSTOM_TLS_FIXTURE));
    expect(custom.observed.tls.caUrl).toBeUndefined();
    expect(custom.observed.tls.caSha256).toBeUndefined();
    expect(custom.configured.listenInterfaces).toEqual([]);
    expect(custom.configured.listenAddress).toBe('192.168.1.1');
  });

  it('rejects unknown enum values and unexpected fields strictly', () => {
    expect(
      PanelAccessWireSchema.safeParse({
        ...PANEL_ACCESS_FIXTURE,
        configured: {
          ...PANEL_ACCESS_FIXTURE.configured,
          status: 'unknown_status',
        },
      }).success
    ).toBe(false);

    expect(
      PanelAccessWireSchema.safeParse({
        ...PANEL_ACCESS_FIXTURE,
        observed: {
          ...PANEL_ACCESS_FIXTURE.observed,
          tls: {
            ...PANEL_ACCESS_FIXTURE.observed.tls,
            private_key_path: '/etc/ssl/panel.key',
          },
        },
      }).success
    ).toBe(false);
  });
});
