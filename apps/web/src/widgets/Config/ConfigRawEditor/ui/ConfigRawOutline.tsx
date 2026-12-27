import { ListTree } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { type JsoncOutlineEntry, jsoncOutline } from '@shared/lib/jsonc';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@shared/ui';

import { CONFIG_RAW_EDITOR_NS } from '../i18n/ConfigRawEditor.namespace.generated';
import { ConfigRawOutlineEntry } from './ConfigRawOutlineEntry';

/** Cursor-jump outline of root sections and nested lists, parsed lazily only while open (buttons, not links). */
export function ConfigRawOutline({
  text,
  onJump,
}: {
  text: string;
  /** Select the section key in the field and scroll to it. */
  onJump: (offset: number, length: number) => void;
}) {
  const { t } = useTranslation(CONFIG_RAW_EDITOR_NS);
  const [open, setOpen] = useState(false);
  const outline = useMemo(() => (open ? jsoncOutline(text) : []), [open, text]);

  function jump(entry: JsoncOutlineEntry) {
    setOpen(false);
    onJump(entry.offset, entry.length);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant='ghost'
            size='icon-sm'
            aria-label={t('outline.open')}
            className='text-muted-foreground hover:text-foreground'
          />
        }
      >
        <ListTree />
      </PopoverTrigger>
      <PopoverContent align='end' className='max-h-96 overflow-y-auto'>
        {outline.length === 0 ? (
          <p className='text-xs text-muted-foreground'>{t('outline.empty')}</p>
        ) : (
          <ul aria-label={t('outline.label')} className='flex flex-col'>
            {outline.map((entry) => (
              <li key={entry.offset}>
                <ConfigRawOutlineEntry entry={entry} onJump={jump} />
                {entry.children.length > 0 && (
                  <ul className='flex flex-col pl-4'>
                    {entry.children.map((child) => (
                      <li key={child.offset}>
                        <ConfigRawOutlineEntry entry={child} onJump={jump} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
