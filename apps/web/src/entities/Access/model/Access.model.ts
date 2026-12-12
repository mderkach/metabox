import type {
  PanelConfigStatus,
  PanelDriftField,
  PanelHostPolicy,
  PanelInvalidField,
  PanelListenMode,
  PanelOriginPolicy,
  PanelTLSSource,
} from '../api/Access.schema';

export type {
  PanelConfigStatus,
  PanelDriftField,
  PanelHostPolicy,
  PanelInvalidField,
  PanelListenMode,
  PanelOriginPolicy,
  PanelTLSSource,
};

export interface PanelListenersObserved {
  bound: string[];
  failed: string[];
  wildcard: boolean;
}

export interface PanelRestrictionsObserved {
  hostPolicy: PanelHostPolicy;
  originPolicy: PanelOriginPolicy;
  allowedOrigin?: string;
  allowedOriginHost?: string;
}

export interface PanelTLSObserved {
  enabled: boolean;
  source: PanelTLSSource;
  redirectHttp: boolean;
  hosts: string[];
  expiresAt?: string;
  caUrl?: string;
  caSha256?: string;
  caExpiresAt?: string;
}

export interface PanelAccessObserved {
  listeners: PanelListenersObserved;
  restrictions: PanelRestrictionsObserved;
  tls: PanelTLSObserved;
}

export interface PanelAccessConfigured {
  status: PanelConfigStatus;
  listenMode?: PanelListenMode;
  listenInterfaces: string[];
  listenAddress?: string;
  listenPort?: number;
  httpsEnabled?: boolean;
  tlsSource?: PanelTLSSource;
  invalidFields: PanelInvalidField[];
}

export interface PanelAccess {
  observed: PanelAccessObserved;
  configured: PanelAccessConfigured;
  drift: PanelDriftField[];
}
