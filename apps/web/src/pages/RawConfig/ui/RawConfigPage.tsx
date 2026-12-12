import { useSearch } from '@tanstack/react-router';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  CONFIG_SECTION,
  ConfigDocumentState,
  ruleNodePath,
  sectionNodePath,
  useConfigDocument,
} from '@entities/Config';
import { ConfigDnsAlignmentJsonPanel } from '@features/Config/ConfigDnsAlignment';
import type { PageLink } from '@shared/lib/navigation';
import { Alert, AlertDescription, AlertTitle, QueryFailure, SURFACE, SkeletonRows } from '@shared/ui';
import { ConfigRawEditor, type ConfigRawEditorHandle } from '@widgets/Config/ConfigRawEditor';

import { RAW_CONFIG_NS } from '../i18n/RawConfig.namespace.generated';

/**
 * The whole config as text.
 *
 * The screen has no edit rollback of its own: the document is owned by the apply bar, and
 * "Discard changes" is there, next to the diff and apply.
 */
export function RawConfigPage({ simpleLink }: { simpleLink?: PageLink } = {}) {
  const { t } = useTranslation(RAW_CONFIG_NS);
  const { rule, dnsRule, dnsDefault, finding } = useSearch({ strict: false });
  const raw = useConfigDocument();
  const applied = ConfigDocumentState.use.applied();
  const replace = ConfigDocumentState.use.replace();
  const editorRef = useRef<ConfigRawEditorHandle>(null);

  let revealPath;
  if (typeof rule === 'number' && Number.isInteger(rule) && rule > 0) {
    revealPath = ruleNodePath(rule);
  } else if (typeof dnsRule === 'number' && Number.isInteger(dnsRule) && dnsRule > 0) {
    revealPath = sectionNodePath(CONFIG_SECTION.DnsRules, dnsRule - 1);
  } else if (dnsDefault === true) {
    revealPath = ['dns'];
  }

  return (
    <div className='flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 py-5 sm:px-6'>
      {raw.query.isPending && <SkeletonRows className={SURFACE} />}

      {raw.query.isLoadingError && <QueryFailure messageKey='source.config' query={raw.query} />}

      {raw.notParsed && (
        <Alert>
          <AlertTitle>{t('rejected.title')}</AlertTitle>
          <AlertDescription>{t('rejected.description')}</AlertDescription>
        </Alert>
      )}

      {raw.text !== null && (
        <>
          <ConfigDnsAlignmentJsonPanel
            text={raw.text}
            activeFindingId={typeof finding === 'string' && finding !== '' ? finding : undefined}
            simpleLink={simpleLink}
            onJumpPath={(path) => {
              editorRef.current?.selectPath(path);
            }}
          />
          <ConfigRawEditor
            ref={editorRef}
            key={raw.revision}
            text={raw.text}
            baseText={applied ?? undefined}
            onChange={replace}
            issues={raw.issues}
            revealPath={revealPath}
          />
        </>
      )}
    </div>
  );
}
