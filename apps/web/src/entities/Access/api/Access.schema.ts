import { z } from 'zod';

export const PanelHostPolicySchema = z.enum(['ip_and_localhost']);
export const PanelOriginPolicySchema = z.enum(['same_host']);
export const PanelTLSSourceSchema = z.enum(['none', 'daemon_ca', 'custom']);
export const PanelConfigStatusSchema = z.enum(['available', 'invalid', 'unavailable', 'read_failed']);
export const PanelListenModeSchema = z.enum(['interfaces', 'address']);
export const PanelDriftFieldSchema = z.enum(['https', 'tls_certificate', 'listen_port', 'listen_address']);
export const PanelInvalidFieldSchema = z.enum(['https', 'https_cert', 'https_key', 'listen_port']);

export const PanelListenersObservedWireSchema = z.strictObject({
  bound: z.array(z.string()),
  failed: z.array(z.string()),
  wildcard: z.boolean(),
});

export const PanelRestrictionsObservedWireSchema = z.strictObject({
  host_policy: PanelHostPolicySchema,
  origin_policy: PanelOriginPolicySchema,
  allowed_origin: z.string().optional(),
  allowed_origin_host: z.string().optional(),
});

export const PanelTLSObservedWireSchema = z.strictObject({
  enabled: z.boolean(),
  source: PanelTLSSourceSchema,
  redirect_http: z.boolean(),
  hosts: z.array(z.string()).optional(),
  expires_at: z.string().optional(),
  ca_url: z.string().optional(),
  ca_sha256: z.string().optional(),
  ca_expires_at: z.string().optional(),
});

export const PanelAccessObservedWireSchema = z.strictObject({
  listeners: PanelListenersObservedWireSchema,
  restrictions: PanelRestrictionsObservedWireSchema,
  tls: PanelTLSObservedWireSchema,
});

export const PanelAccessConfiguredWireSchema = z.strictObject({
  status: PanelConfigStatusSchema,
  listen_mode: PanelListenModeSchema.optional(),
  listen_interfaces: z.array(z.string()).optional(),
  listen_address: z.string().optional(),
  listen_port: z.int().optional(),
  https_enabled: z.boolean().optional(),
  tls_source: PanelTLSSourceSchema.optional(),
  invalid_fields: z.array(PanelInvalidFieldSchema).optional(),
});

export const PanelAccessWireSchema = z.strictObject({
  observed: PanelAccessObservedWireSchema,
  configured: PanelAccessConfiguredWireSchema,
  drift: z.array(PanelDriftFieldSchema),
});

export type PanelHostPolicy = z.infer<typeof PanelHostPolicySchema>;
export type PanelOriginPolicy = z.infer<typeof PanelOriginPolicySchema>;
export type PanelTLSSource = z.infer<typeof PanelTLSSourceSchema>;
export type PanelConfigStatus = z.infer<typeof PanelConfigStatusSchema>;
export type PanelListenMode = z.infer<typeof PanelListenModeSchema>;
export type PanelDriftField = z.infer<typeof PanelDriftFieldSchema>;
export type PanelInvalidField = z.infer<typeof PanelInvalidFieldSchema>;
export type PanelAccessWire = z.infer<typeof PanelAccessWireSchema>;
