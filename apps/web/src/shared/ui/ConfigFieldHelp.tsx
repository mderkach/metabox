import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { CircleHelp, X } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from './shadcn/popover';

export function ConfigFieldHelp({
  label,
  fieldKey,
  description,
  descriptionLanguage,
  replacement,
  platform,
  compact = false,
}: {
  label: string;
  fieldKey: string;
  description?: string;
  descriptionLanguage?: 'en' | 'ru';
  replacement?: string;
  platform?: string;
  compact?: boolean;
}) {
  const { t } = useTranslation(SHARED_NS);
  const trigger = useRef<HTMLButtonElement>(null);
  const showReplacement = replacement !== undefined && description?.includes(replacement) !== true;

  return (
    <Popover>
      <PopoverTrigger
        ref={trigger}
        aria-label={t('configField.help', { name: label })}
        onClick={(event) => {
          event.stopPropagation();
        }}
        render={
          <Button
            type='button'
            size={compact ? 'icon-xs' : 'icon-sm'}
            variant='ghost'
            className={cn('text-muted-foreground', compact ? 'relative z-10' : 'pointer-coarse:size-11')}
          />
        }
      >
        <CircleHelp aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        side='top'
        align='start'
        sideOffset={6}
        finalFocus={(interaction) => (interaction === 'keyboard' ? trigger.current : true)}
        className='max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto p-3 wrap-anywhere motion-reduce:animate-none!'
      >
        <div className='flex items-start justify-between gap-2'>
          <PopoverTitle className='pt-1'>{label}</PopoverTitle>
          <PopoverPrimitive.Close
            aria-label={t('configField.closeHelp')}
            onClick={(event) => {
              event.stopPropagation();
            }}
            render={<Button type='button' variant='ghost' size='icon-sm' />}
          >
            <X aria-hidden />
          </PopoverPrimitive.Close>
        </div>
        <dl className='min-w-0 rounded-md bg-muted px-2.5 py-2'>
          <dt className='text-xs text-muted-foreground'>{t('configField.key')}</dt>
          <dd className='mt-0.5 font-mono text-xs text-foreground'>
            <code translate='no'>{fieldKey}</code>
          </dd>
        </dl>
        {description !== undefined && (
          <PopoverDescription lang={descriptionLanguage} className='leading-5'>
            {description}
          </PopoverDescription>
        )}
        {platform !== undefined && (
          <dl className='text-xs'>
            <dt className='text-muted-foreground'>{t('configField.platform')}</dt>
            <dd lang='en'>{platform}</dd>
          </dl>
        )}
        {showReplacement && (
          <dl className='text-sm'>
            <dt className='text-muted-foreground'>{t('configField.replacement')}</dt>
            <dd className='font-mono'>
              <code translate='no'>{replacement}</code>
            </dd>
          </dl>
        )}
      </PopoverContent>
    </Popover>
  );
}
