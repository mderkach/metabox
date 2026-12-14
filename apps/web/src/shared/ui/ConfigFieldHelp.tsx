import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { Link } from '@tanstack/react-router';
import { CircleHelp, X } from 'lucide-react';
import { use, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '../i18n';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { ConfigFieldTargetContext } from './ConfigFieldTarget.context';
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from './shadcn/popover';

export interface ConfigFieldReplacementTarget {
  readonly path: string;
  readonly sourcePath: string;
  readonly key: string;
  readonly label: string;
  readonly actionLabel?: string;
}

export function ConfigFieldHelp({
  label,
  fieldKey,
  description,
  descriptionLanguage,
  replacement,
  replacementTarget,
  platform,
  compact = false,
}: {
  label: string;
  fieldKey: string;
  description?: string;
  descriptionLanguage?: 'en' | 'ru';
  replacement?: string;
  replacementTarget?: ConfigFieldReplacementTarget;
  platform?: string;
  compact?: boolean;
}) {
  const { t } = useTranslation(SHARED_NS);
  const targetResolver = use(ConfigFieldTargetContext);
  const trigger = useRef<HTMLButtonElement>(null);
  const navigating = useRef(false);
  const [open, setOpen] = useState(false);

  const resolvedTarget =
    replacementTarget === undefined || targetResolver === null
      ? null
      : targetResolver.resolveTarget(replacementTarget.path, replacementTarget.sourcePath);
  const hasActionableTarget = resolvedTarget !== null && replacementTarget !== undefined;
  const showPlainReplacement =
    !hasActionableTarget && replacement !== undefined && description?.includes(replacement) !== true;

  const actionText = hasActionableTarget
    ? (replacementTarget.actionLabel ??
      t(resolvedTarget.kind === 'form' ? 'configField.openTarget' : 'configField.openTargetInJson', {
        name: replacementTarget.label,
      }))
    : undefined;

  function onOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      navigating.current = false;
    }
  }

  function onActivateTarget() {
    if (resolvedTarget === null || resolvedTarget.kind === 'link') return;

    navigating.current = true;
    setOpen(false);
    resolvedTarget.open();
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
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
        finalFocus={(interaction) => {
          if (navigating.current) {
            navigating.current = false;
            return false;
          }

          return interaction === 'keyboard' ? trigger.current : true;
        }}
        className='max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto p-3 wrap-anywhere motion-reduce:animate-none!'
      >
        <div className='flex items-start justify-between gap-2'>
          <PopoverTitle className='min-w-0 pt-1'>{label}</PopoverTitle>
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
        {hasActionableTarget && (
          <dl className='flex min-w-0 flex-col gap-1.5 text-sm'>
            <dt className='text-xs text-muted-foreground'>{t('configField.replacement')}</dt>
            <dd className='flex min-w-0 flex-col items-start gap-2'>
              <code translate='no' className='font-mono text-xs text-foreground'>
                {replacementTarget.key}
              </code>
              {resolvedTarget.kind === 'link' ? (
                <Link
                  to={resolvedTarget.to}
                  search={resolvedTarget.search}
                  onClick={(event) => {
                    event.stopPropagation();
                    navigating.current = true;
                    setOpen(false);
                  }}
                  className='-mx-1 inline-flex min-h-8 max-w-full items-center rounded-md px-1 py-1.5 text-left text-sm font-medium text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-md:min-h-11 pointer-coarse:min-h-11'
                >
                  {actionText}
                </Link>
              ) : (
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal max-md:min-h-11 pointer-coarse:min-h-11'
                  onClick={(event) => {
                    event.stopPropagation();
                    onActivateTarget();
                  }}
                >
                  {actionText}
                </Button>
              )}
            </dd>
          </dl>
        )}
        {showPlainReplacement && (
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
