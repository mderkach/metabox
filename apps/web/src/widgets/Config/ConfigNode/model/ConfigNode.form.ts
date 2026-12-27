import {
  isNodeRecognized,
  isSectionSettingsRecognized,
  isSettingsSection,
  registryOfSection,
  toSectionSettings,
  type GenericSection,
} from '@entities/Config';
import { hasNodeOverride } from '@features/Config/ConfigNodeForm';

import { FORM_POLICY, NODE_FORM_POLICY } from './ConfigNode.constants';

export function isNodeObject(node: unknown): node is Record<string, unknown> {
  return typeof node === 'object' && node !== null && !Array.isArray(node);
}

/**
 * Resolves whether a section node uses a registry auto-form, section settings form, or raw text.
 * Sets `recognized: false` when the schema rejects the node so it opens in text mode without hiding unknown fields.
 */
export function toNodeForm(section: GenericSection, node: unknown) {
  const registry = registryOfSection(section);
  const type: unknown = isNodeObject(node) ? node.type : undefined;
  const settingsSection = registry === null && isSettingsSection(section) ? section : null;
  const settings = settingsSection === null ? null : toSectionSettings(settingsSection, node);
  const hasNodeForm =
    registry !== null &&
    (NODE_FORM_POLICY[registry] === FORM_POLICY.Auto || (typeof type === 'string' && hasNodeOverride(registry, type)));
  const recognized =
    (hasNodeForm && isNodeRecognized(registry, node)) ||
    (settingsSection !== null && settings !== null && isSectionSettingsRecognized(settingsSection, settings));

  return {
    registry: hasNodeForm ? registry : null,
    settingsSection,
    settings,
    hasForm: hasNodeForm || settings !== null,
    recognized,
  };
}
