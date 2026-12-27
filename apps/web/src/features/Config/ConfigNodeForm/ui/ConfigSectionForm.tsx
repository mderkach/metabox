import { sectionSettingsPath, sectionSettingsSchema, type SettingsSection } from '@entities/Config';

import type { ConfigNodeFormModel } from '../model';
import { ConfigNodeFormBody } from './ConfigNodeFormBody';

/**
 * Leaf-editing form for scalar section settings (excluding sibling lists like `rules`/`servers`).
 * Expects schema-recognized `settings` so the resolver does not block saves on unknown keys.
 */
export function ConfigSectionForm({ section, settings }: { section: SettingsSection; settings: ConfigNodeFormModel }) {
  const path = sectionSettingsPath(section);

  return (
    <ConfigNodeFormBody
      schema={sectionSettingsSchema(section)}
      override={null}
      path={path}
      prefix={path.join('.') + '.'}
      node={settings}
      builtTags={null}
    />
  );
}
