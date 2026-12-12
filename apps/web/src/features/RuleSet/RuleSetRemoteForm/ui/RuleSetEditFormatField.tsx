import { useFormContext, useWatch } from 'react-hook-form';

import { defaultFormatOf } from '@entities/RuleSet';

import type { RuleSetEditModel } from '../model/RuleSetEdit.schema';
import { RuleSetRemoteFormatField } from './RuleSetRemoteFormatField';

/** Shows format when the URL has no `.srs`/`.json` extension or the node carries an explicit non-default override. */
export function RuleSetEditFormatField({ explicitOverride = false }: { explicitOverride?: boolean }) {
  const { control } = useFormContext<RuleSetEditModel>();
  const url = useWatch({ control, name: 'url' });
  const format = useWatch({ control, name: 'format' });

  if (url === null) {
    return null;
  }

  const derived = defaultFormatOf(url.trim());
  const showOverride = explicitOverride || (derived !== '' && format !== '' && format !== derived);

  return <RuleSetRemoteFormatField showOverride={showOverride} />;
}
