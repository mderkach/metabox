import { Plus, Trash2 } from 'lucide-react';
import { useId, useRef } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';
import { SECRET_MASK } from '@shared/lib/secretMask';
import { Button, ConfigFieldHelp, Input, Label, SecretInput } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { UNSET, type ConfigNodeFormModel } from '../model';
import { listenBindScope } from '../model/ConfigNodeForm.validators';

type UserEntry = Record<string, unknown>;

function readUsers(value: unknown): UserEntry[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function readUserKey(entry: UserEntry, lower: 'username' | 'password', upper: 'Username' | 'Password'): string {
  const val = entry[lower] ?? entry[upper];

  return typeof val === 'string' ? val : '';
}

function updateUserKey(
  entry: UserEntry,
  lower: 'username' | 'password',
  upper: 'Username' | 'Password',
  next: string
): UserEntry {
  // Preserve legacy capitalized key casing on untouched legacy entries; new rows use canonical lowercase.
  const key = Object.hasOwn(entry, upper) && !Object.hasOwn(entry, lower) ? upper : lower;

  return { ...entry, [key]: next };
}

export function ConfigNodeFormMixedUsers() {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const { control } = useFormContext<ConfigNodeFormModel>();
  const listen = useWatch({ control, name: 'listen' });
  const usersMetadata = useConfigFieldMetadata('inbound', 'mixed', 'users');
  const usernameMetadata = useConfigFieldMetadata('inbound', 'mixed', 'users.*.username');
  const passwordMetadata = useConfigFieldMetadata('inbound', 'mixed', 'users.*.password');
  const baseId = useId();
  const rowKeys = useRef<string[]>([]);
  const nextRowKey = useRef(0);
  const scope = listenBindScope(listen);

  function ensureRowKeys(count: number): readonly string[] {
    while (rowKeys.current.length < count) {
      nextRowKey.current += 1;
      rowKeys.current.push(`row-${String(nextRowKey.current)}`);
    }

    if (rowKeys.current.length > count) {
      rowKeys.current = rowKeys.current.slice(0, count);
    }

    return rowKeys.current;
  }

  return (
    <Controller
      control={control}
      name='users'
      render={({ field }) => {
        const users = readUsers(field.value);
        const keys = ensureRowKeys(users.length);

        function commit(next: UserEntry[]) {
          field.onChange(next.length === 0 ? UNSET : next);
        }

        return (
          <div className='flex min-w-0 flex-col gap-3'>
            <p className='text-xs text-muted-foreground'>
              {scope === 'loopback' ? t('guided.mixedBindLoopback') : t('guided.mixedBindNetwork')}
            </p>
            <div className='flex items-center gap-1'>
              <span className='text-xs font-medium text-foreground'>{usersMetadata.label}</span>
              <ConfigFieldHelp {...usersMetadata} />
            </div>
            {users.length === 0 ? (
              <p className='text-xs text-muted-foreground'>{t('guided.mixedNoUsers')}</p>
            ) : (
              <div className='flex flex-col gap-3'>
                {users.map((entry, index) => {
                  const rowKey = keys[index] ?? '';
                  const userId = `${baseId}-u-${rowKey}`;
                  const passId = `${baseId}-p-${rowKey}`;

                  return (
                    <div
                      key={rowKey}
                      className='grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end'
                    >
                      <div className='flex min-w-0 flex-col gap-1'>
                        <Label htmlFor={userId}>{usernameMetadata.label}</Label>
                        <Input
                          id={userId}
                          value={readUserKey(entry, 'username', 'Username')}
                          autoComplete='off'
                          spellCheck={false}
                          className='font-mono'
                          onBlur={field.onBlur}
                          onChange={(event) => {
                            const updated = users.map((item, idx) =>
                              idx === index ? updateUserKey(item, 'username', 'Username', event.target.value) : item
                            );

                            commit(updated);
                          }}
                        />
                      </div>
                      <div className='flex min-w-0 flex-col gap-1'>
                        <Label htmlFor={passId}>{passwordMetadata.label}</Label>
                        <SecretInput
                          id={passId}
                          label={passwordMetadata.label}
                          mask={SECRET_MASK.Whole}
                          value={readUserKey(entry, 'password', 'Password')}
                          onBlur={field.onBlur}
                          onValueChange={(value) => {
                            const updated = users.map((item, idx) =>
                              idx === index ? updateUserKey(item, 'password', 'Password', value) : item
                            );

                            commit(updated);
                          }}
                        />
                      </div>
                      <Button
                        type='button'
                        variant='ghost'
                        size='icon'
                        className='text-destructive max-md:min-h-11 max-md:min-w-11'
                        aria-label={t('guided.mixedRemoveUser', { index: index + 1 })}
                        onClick={() => {
                          rowKeys.current = rowKeys.current.filter((_k, idx) => idx !== index);
                          commit(users.filter((_item, idx) => idx !== index));
                        }}
                      >
                        <Trash2 className='size-4' aria-hidden='true' />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='self-start max-md:min-h-11'
              onMouseDown={(event) => {
                // Keep empty auto-focused fields from blurring and shifting the button away before click fires.
                event.preventDefault();
              }}
              onClick={() => {
                commit([...users, { username: '', password: '' }]);
              }}
            >
              <Plus data-icon='inline-start' />
              {t('guided.mixedAddUser')}
            </Button>
          </div>
        );
      }}
    />
  );
}
