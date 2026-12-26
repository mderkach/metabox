import { useTranslation } from 'react-i18next';

import { FIELD_METADATA } from '@shared/api/fieldMetadata.generated';
import { SHARED_NS } from '@shared/i18n';

function configFieldMetadata(registry: string, type: string | undefined, fieldPath: string) {
  const shared = FIELD_METADATA[`${registry}::${fieldPath}`];
  const scoped = type === undefined ? undefined : FIELD_METADATA[`${registry}:${type}:${fieldPath}`];

  return { ...shared, ...scoped };
}

function readableFieldKey(key: string) {
  const words = key.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function isConfigFieldDeprecated(registry: string, type: string | undefined, fieldPath: string): boolean {
  return configFieldMetadata(registry, type, fieldPath).deprecated === true;
}

export function useConfigFieldMetadata(registry: string, type: string | undefined, fieldPath: string) {
  const { i18n } = useTranslation(SHARED_NS);
  const language = i18n.resolvedLanguage?.startsWith('ru') === true ? 'ru' : 'en';
  const fieldKey = fieldPath.split('.').at(-1) ?? fieldPath;
  const metadata = configFieldMetadata(registry, type, fieldPath);
  const descriptionLanguage: 'en' | 'ru' = metadata.description?.[language] !== undefined ? language : 'en';
  const targetMeta = metadata.replacementTarget;
  let replacementTarget:
    | {
        readonly path: string;
        readonly sourcePath: string;
        readonly key: string;
        readonly label: string;
        readonly actionLabel?: string;
      }
    | undefined;

  if (targetMeta !== undefined) {
    const targetMetadata = configFieldMetadata(registry, type, targetMeta.path);
    const targetKey = targetMeta.path.split('.').at(-1) ?? targetMeta.path;
    const targetLabel = targetMetadata.label?.[language] ?? targetMetadata.label?.en ?? readableFieldKey(targetKey);

    replacementTarget = {
      path: targetMeta.path,
      sourcePath: fieldPath,
      key: targetKey,
      label: targetLabel,
      actionLabel: targetMeta.action?.[language] ?? targetMeta.action?.en,
    };
  }

  return {
    fieldKey,
    label: metadata.label?.[language] ?? metadata.label?.en ?? readableFieldKey(fieldKey),
    description: metadata.description?.[descriptionLanguage],
    descriptionLanguage,
    deprecated: metadata.deprecated === true,
    platform: metadata.platform,
    replacement: metadata.replacement,
    replacementTarget,
  };
}
