import { useTranslation } from 'react-i18next';

import { ruleNodePath, useConfigRawEntry } from '@entities/Config';
import { checkRuleNode } from '@entities/Rule';
import { JsonDraftEntry } from '@shared/ui';

import { RULE_RAW_NS } from '../i18n/RuleRaw.namespace.generated';

export function RuleRawEditor({ index, node, onReplace }: { index: number; node: unknown; onReplace: () => void }) {
  const { t } = useTranslation(RULE_RAW_NS);
  const editor = useConfigRawEntry(ruleNodePath(index), node, checkRuleNode);

  return (
    <JsonDraftEntry
      editor={editor}
      editorId={`rule-raw-${String(index)}`}
      label={t('editor.label', { index })}
      warningTitle={t('unknownNode')}
      onReplace={onReplace}
    />
  );
}
