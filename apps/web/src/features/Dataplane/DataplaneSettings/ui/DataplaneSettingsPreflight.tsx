import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import type { PageLink, StaticPagePath } from '@shared/lib/navigation';

import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import type { SettingsEnableIssue } from '../model/DataplaneSettings.preflight';

export function DataplaneSettingsPreflight({
  issues,
  devicesTo,
  inboundsTo,
  routeTo,
}: {
  issues: readonly SettingsEnableIssue[];
  devicesTo: StaticPagePath;
  inboundsTo: PageLink;
  routeTo: PageLink;
}) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  if (issues.length === 0) return null;
  return (
    <div role='alert' className='space-y-3 rounded-md border border-signal-warn/40 p-3 text-sm'>
      <p className='font-semibold'>{t('preflight.title')}</p>
      <ul className='space-y-3'>
        {issues.map((issue) => {
          let link: PageLink = inboundsTo;
          if (issue.kind === 'sources') link = { to: devicesTo };
          if (issue.kind === 'bypass' || issue.kind === 'config') link = routeTo;
          return (
            <li key={issue.kind} className='space-y-1'>
              <p className='text-pretty'>{t(`preflight.${issue.kind}`)}</p>
              {'expected' in issue && (
                <p className='wrap-anywhere'>
                  {t('preflight.values', {
                    expected: issue.expected,
                    observed: issue.observed.join(', ') || t('preflight.missing'),
                  })}
                </p>
              )}
              <Link
                {...link}
                className='inline-flex items-center py-1 font-medium underline underline-offset-3 focus-visible:outline-ring pointer-coarse:min-h-11'
              >
                {t(issue.kind === 'sources' ? 'devicesLink' : 'preflight.editor')}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
