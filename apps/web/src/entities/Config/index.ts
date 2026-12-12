export { CONFIG_ENDPOINT } from './api/Config.endpoints';
export { applyConfig, confirmApply, getConfig, getConfigVersion, restoreConfigVersion } from './api/Config.api';
export {
  CONFIG_QUERY,
  getApplyStateOptions,
  getConfigListsOptions,
  getConfigOptions,
  getConfigVersionsOptions,
  parseConfig,
  useApplyTransaction,
  useConfig,
  useConfigLists,
  useConfigListStats,
  useConfigVersions,
  useSaveApplyTransaction,
} from './api/Config.query';
export type { ConfigIssue, ParsedConfig } from './api/Config.query';
export { isConfigFieldDeprecated, useConfigFieldMetadata } from './model/Config.fieldMetadata';
export { toCheckFailure, toConfigVersions, toWorkdirMismatch } from './model/Config.adapter';
export {
  CACHE_FILE_PATH,
  CONFIG_SECTION,
  findValue,
  GENERIC_SECTIONS,
  hasRuleSetCache,
  insertValue,
  isGenericSection,
  moveValue,
  nameValue,
  parseSectionSearch,
  readConfiguredOutbounds,
  readConfiguredProviders,
  readRuleNames,
  readRules,
  readRuleSets,
  readRuleSetTags,
  readSectionNodes,
  removeValue,
  ruleNodePath,
  RULE_SETS_PATH,
  RULES_PATH,
  ruleSetNodePath,
  sectionNodePath,
  sectionSize,
  setValue,
  toFinalOutbound,
  toOutboundTags,
  toOutboundTypes,
  toURLTestTolerances,
} from './model/Config.model';
export type {
  CheckFailure,
  ConfigDocument,
  ConfiguredOutboundEntry,
  ConfiguredOutboundsInventory,
  ConfiguredProvidersInventory,
  ConfigListStat,
  ConfigSection,
  ConfigVersion,
  ConfigVersions,
  GenericSection,
  WorkdirMismatch,
} from './model/Config.model';
export { findUnbuiltNodes, findUnbuiltOptions, unbuiltOptionOf } from './model/Config.build';
export { CONFIG_CHANGE, toConfigChanges } from './model/Config.changes';
export type { ConfigChange, NodeListSection } from './model/Config.changes';
export {
  CONFIG_REFERENCE,
  dnsResolverReferenceTags,
  findOutboundReferences,
  findReferences,
} from './model/Config.references';
export type { ConfigReference, OutboundReference } from './model/Config.references';
export {
  hasSubscriptionTagConflict,
  isCacheWriterNode,
  readCacheWriterTags,
  readSubscriptionTagReservations,
} from './model/Config.subscriptionTags';
export {
  CONFIG_SECRET_KEYS,
  findIntroducedMaskPlaceholders,
  isSecretKey,
  MASK_REASON,
  maskJsoncText,
  maskSettingSummaryValue,
} from './model/Config.secrets';
export type { MaskedJsoncProjection, MaskPlaceholderIssue, MaskReason } from './model/Config.secrets';
export { toElementName } from './model/Config.array';
export { compactNode, diffNode } from './model/Config.patch';
export { DEFAULT_XHTTP_PADDING, isValidXhttpPadding } from './model/Config.xhttp';
export {
  isListSettingsSection,
  isSectionSettingsRecognized,
  isSettingsSection,
  readSectionSettings,
  sectionSettingsPath,
  sectionSettingsSchema,
  toSectionSettings,
} from './model/Config.settings';
export type { ListSettingsSection, SettingsSection } from './model/Config.settings';
export type { NodeEdit } from './model/Config.patch';
export {
  buildTagOfType,
  isNodeRecognized,
  newSectionNode,
  NODE_REGISTRY,
  nodeSchemaOf,
  HYSTERIA2_SALAMANDER_SCHEMA,
  VLESS_XHTTP_SCHEMA,
  nodeVariants,
  readNodeTags,
  registryOfSection,
  supportsVlessRealityHybridKeyShare,
} from './model/Config.registry';
export type { NodeRegistry } from './model/Config.registry';
export type { UnbuiltNode, UnbuiltOption } from './model/Config.build';
export { useConfigDocument, useConfigFileLoad, useConfigLoad } from './model/Config.document';
export type { ConfigDocumentView } from './model/Config.document';
export { ConfigDocumentState, ConfigDocumentStore, replaceReviewedDraft } from './model/Config.store';
export {
  selectConfigCurrent,
  selectConfigDirty,
  selectConfigLoaded,
  selectConfigStale,
  selectListChanges,
} from './model/Config.selectors';
export type { ListChanges } from './model/Config.selectors';
export { useConfigCurrent, useConfigDiff, useConfigDirty, useConfigStale, useListChanges } from './model/Config.hooks';

export {
  dnsPathOverride,
  effectiveDnsTag,
  eligibleDnsExit,
  eligibleResolvers,
  hasDomainDnsIngress,
  hasVerifiedDnsCore,
  onlyKeys,
  strings,
} from './model/Config.dnsPath';
export {
  canStartManagedConfig,
  hasManagedCatalogIngress,
  managedCatalogPath,
  managedStarterExit,
  planManagedStarter,
  type ManagedDnsPlane,
} from './model/Config.dnsPathManaged';
export {
  ALIGNMENT_MATCHER_KEYS,
  analyzeDnsRouteAlignment,
  comparePathEndpoints,
  planDnsAlignmentRepair,
  type AlignmentMatcherKey,
  type AlignmentUnknownReason,
  type DnsAlignmentFinding,
  type DnsAlignmentOptions,
  type DnsAlignmentRepairResult,
  type DnsAlignmentSummary,
  type DnsMatchOrigin,
  type DnsRepairPlan,
  type DnsRepairReason,
  type PathEndpoint,
} from './model/Config.dnsAlignment';
export { nodePreset } from './model/Config.nodePreset';
export { useConfigRawEntry } from './model/Config.rawEntry';
export { BOOLEAN_GROUP_FLAG, FIELD_KIND, toFieldPlan, toVariants, unwrap } from './model/Config.schemaShape';
export type { FieldKind, FieldPlan, SchemaVariant } from './model/Config.schemaShape';
