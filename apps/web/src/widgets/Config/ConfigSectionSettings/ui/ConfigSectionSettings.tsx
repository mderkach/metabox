import { ChevronRight } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  isSectionSettingsRecognized,
  readSectionSettings,
  useConfigDocument,
  type ListSettingsSection,
} from '@entities/Config';
import { ConfigSectionForm } from '@features/Config/ConfigNodeForm';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Badge, Button, ConfigFieldTargetContext, SURFACE, type ConfigFieldTargetResolver } from '@shared/ui';

import { CONFIG_SECTION_SETTINGS_NS } from '../i18n/ConfigSectionSettings.namespace.generated';

/**
 * Scalars of the `route` or `dns` section as a card above its list. Collapsed by
 * default: they are edited rarely, and an expanded form would push the list down —
 * so even expanded it is no taller than part of the screen.
 * The collapsed body stays mounted, and what was typed is not lost.
 *
 * The form does not open a section with an unfamiliar field: the schema will not accept it, and
 * not a single field could be saved.
 */
export function ConfigSectionSettings({ section }: { section: ListSettingsSection }) {
  const { t } = useTranslation(CONFIG_SECTION_SETTINGS_NS);
  const document = useConfigDocument();
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const bodyId = useId();
  const text = document.text;
  const settings = useMemo(() => (text === null ? null : readSectionSettings(text, section)), [text, section]);
  const recognized = useMemo(
    () => settings !== null && isSectionSettingsRecognized(section, settings),
    [settings, section]
  );
  const targetResolver = useMemo<ConfigFieldTargetResolver>(
    () => ({
      resolveTarget() {
        return {
          kind: 'link',
          to: '/config/raw',
          search: section === 'dns' ? { dnsDefault: true } : undefined,
        };
      },
    }),
    [section]
  );

  if (!document.query.isSuccess || settings === null) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className={SURFACE}>
      <header className='flex flex-wrap items-center gap-2'>
        <h2 id={headingId} className='min-w-0 grow text-sm'>
          <Button
            variant='ghost'
            size='sm'
            aria-expanded={open}
            aria-controls={bodyId}
            className='h-auto min-h-11 w-full justify-start px-3 text-left whitespace-normal'
            onClick={() => {
              setOpen(!open);
            }}
          >
            <ChevronRight className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
            {t(`title.${section}`)}
          </Button>
        </h2>
        {!recognized && (
          <Badge variant='outline' className='mr-3'>
            {t('rule.uncovered', { ns: SHARED_NS })}
          </Badge>
        )}
      </header>

      <div id={bodyId} hidden={!open} className='flex max-h-[60vh] flex-col gap-3 overflow-y-auto px-3 pb-3'>
        <p className='max-w-help-text text-xs text-pretty text-muted-foreground'>
          {t(recognized ? 'hint' : 'uncovered', { section })}
        </p>
        {/* The revision in the key recreates the form on an update not from the user:
            after discarding changes the field must not keep the discarded value. */}
        {recognized && (
          <ConfigFieldTargetContext value={targetResolver}>
            <ConfigSectionForm key={document.revision} section={section} settings={settings} />
          </ConfigFieldTargetContext>
        )}
      </div>
    </section>
  );
}
