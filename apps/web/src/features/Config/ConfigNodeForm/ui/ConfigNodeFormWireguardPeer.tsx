import { useTranslation } from 'react-i18next';

import { Button } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import type { ConfigNodeFormModel } from '../model';
import { WIREGUARD_PEER_FIELDS } from '../model/ConfigNodeForm.wireguard';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';

export function ConfigNodeFormWireguardPeer({
  node,
  builtTags,
  onRevealAdvanced,
}: {
  node: ConfigNodeFormModel;
  builtTags: readonly string[] | null;
  onRevealAdvanced: () => void;
}) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const extraPeers = Array.isArray(node.peers) && node.peers.length > 1 ? node.peers.length - 1 : 0;

  return (
    <div className='flex min-w-0 flex-col gap-3'>
      {extraPeers > 0 && (
        <div
          role='status'
          className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground'
        >
          <span>{t('guided.wireguardExtraPeers', { count: extraPeers })}</span>
          <Button
            type='button'
            variant='link'
            size='sm'
            className='h-auto px-0 text-xs max-md:min-h-11'
            onClick={onRevealAdvanced}
          >
            {t('guided.wireguardShowAllPeers')}
          </Button>
        </div>
      )}
      <div className='grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]'>
        {WIREGUARD_PEER_FIELDS.map((field) => {
          const full = field.key !== 'peers.0.address' && field.key !== 'peers.0.port';

          return (
            <div key={field.key} className={full ? 'col-span-full min-w-0' : 'min-w-0'}>
              <ConfigNodeFormNodeField field={field} builtTags={builtTags} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
