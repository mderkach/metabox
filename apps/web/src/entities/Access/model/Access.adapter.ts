import type { PanelAccessWire } from '../api/Access.schema';
import type { PanelAccess } from './Access.model';

export function adaptPanelAccess(wire: PanelAccessWire): PanelAccess {
  const { observed, configured, drift } = wire;

  return {
    observed: {
      listeners: {
        bound: observed.listeners.bound,
        failed: observed.listeners.failed,
        wildcard: observed.listeners.wildcard,
      },
      restrictions: {
        hostPolicy: observed.restrictions.host_policy,
        originPolicy: observed.restrictions.origin_policy,
        allowedOrigin: observed.restrictions.allowed_origin,
        allowedOriginHost: observed.restrictions.allowed_origin_host,
      },
      tls: {
        enabled: observed.tls.enabled,
        source: observed.tls.source,
        redirectHttp: observed.tls.redirect_http,
        hosts: observed.tls.hosts ?? [],
        expiresAt: observed.tls.expires_at,
        caUrl: observed.tls.ca_url,
        caSha256: observed.tls.ca_sha256,
        caExpiresAt: observed.tls.ca_expires_at,
      },
    },
    configured: {
      status: configured.status,
      listenMode: configured.listen_mode,
      listenInterfaces: configured.listen_interfaces ?? [],
      listenAddress: configured.listen_address,
      listenPort: configured.listen_port,
      httpsEnabled: configured.https_enabled,
      tlsSource: configured.tls_source,
      invalidFields: configured.invalid_fields ?? [],
    },
    drift,
  };
}
