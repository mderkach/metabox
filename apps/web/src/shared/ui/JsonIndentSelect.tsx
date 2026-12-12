import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { detectIndent } from '../lib/jsonc';
import { RAW_EDITOR_INDENT, type RawEditorIndentMode } from '../lib/rawIndent';
import { cn } from '../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './shadcn/select';

const TWO_SPACES = 2;
const FOUR_SPACES = 4;

const INDENT_MODES = new Set<string>(Object.values(RAW_EDITOR_INDENT));

function isRawEditorIndentMode(value: string): value is RawEditorIndentMode {
  return INDENT_MODES.has(value);
}

/**
 * Compact indent-width selector for raw JSON editors.
 * Displays the detected indentation inside the `Auto` label so the active unit is visible without opening the menu.
 */
export function JsonIndentSelect({
  text,
  mode,
  onModeChange,
  disabled = false,
  className,
}: {
  text: string;
  mode: RawEditorIndentMode;
  onModeChange: (mode: RawEditorIndentMode) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation(SHARED_NS);
  const detected = useMemo(() => detectIndent(text), [text]);
  const detectedLabel = detected.insertSpaces
    ? t('jsonTextarea.indent.spaces', { count: detected.tabSize })
    : t('jsonTextarea.indent.tabInline');

  const items = [
    { value: RAW_EDITOR_INDENT.Auto, label: t('jsonTextarea.indent.auto', { unit: detectedLabel }) },
    { value: RAW_EDITOR_INDENT.Two, label: t('jsonTextarea.indent.spaces', { count: TWO_SPACES }) },
    { value: RAW_EDITOR_INDENT.Four, label: t('jsonTextarea.indent.spaces', { count: FOUR_SPACES }) },
    { value: RAW_EDITOR_INDENT.Tab, label: t('jsonTextarea.indent.tab') },
  ];

  return (
    <Select
      items={items}
      value={mode}
      disabled={disabled}
      onValueChange={(value: string | null) => {
        if (value !== null && isRawEditorIndentMode(value)) {
          onModeChange(value);
        }
      }}
    >
      <SelectTrigger
        size='sm'
        aria-label={t('jsonTextarea.indent.label')}
        className={cn('w-44 max-w-full tabular-nums max-md:min-h-11 pointer-coarse:min-h-11', className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align='end'>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value} className='tabular-nums'>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
