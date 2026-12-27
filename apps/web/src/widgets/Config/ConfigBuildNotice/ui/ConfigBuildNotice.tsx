import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { findUnbuiltNodes, findUnbuiltOptions, type ConfigDocument } from '@entities/Config';
import { useDaemonStatus } from '@entities/Daemon';
import { Alert, AlertDescription, AlertTitle } from '@shared/ui';

import { CONFIG_BUILD_NOTICE_NS } from '../i18n/ConfigBuildNotice.namespace.generated';
import { toNodeName } from '../model/ConfigBuildNotice.model';

/**
 * Advisory banner listing config nodes/options missing from the device binary's build tags
 * (silent until the daemon reports `singboxTags`; never blocks draft editing).
 */
export function ConfigBuildNotice({ config }: { config: ConfigDocument | null }) {
  const { t } = useTranslation(CONFIG_BUILD_NOTICE_NS);
  const status = useDaemonStatus();
  const tags = status.data?.singboxTags ?? null;
  const nodes = findUnbuiltNodes(config, tags);
  const options = findUnbuiltOptions(config, tags);

  if (nodes.length + options.length === 0) {
    return null;
  }

  return (
    <Alert variant='destructive'>
      <TriangleAlert />
      <AlertTitle>{t('title', { count: nodes.length + options.length })}</AlertTitle>
      <AlertDescription>
        <p>{t('description')}</p>
        <ul className='mt-1 flex flex-col gap-0.5'>
          {nodes.map((node) => (
            <li key={`${node.section}.${String(node.index)}`} className='font-mono text-xs'>
              {t('node', { name: toNodeName(node), type: node.type, tag: node.buildTag })}
            </li>
          ))}
          {options.map((option) => (
            <li key={option.path} className='font-mono text-xs'>
              {t('option', { path: option.path, tag: option.buildTag })}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
