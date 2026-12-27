import type { ReactNode } from 'react';

import { UpdateSystemCard } from '@features/Update/UpdateSystem';
import type { StaticPagePath } from '@shared/lib/navigation';
import { Card, CardContent } from '@shared/ui';
import { DaemonServiceControl } from '@widgets/Daemon/DaemonService';

export function SettingsSystem({ interception, configTo }: { interception: ReactNode; configTo: StaticPagePath }) {
  return (
    <div className='grid min-w-0 items-start gap-4'>
      <Card>
        <CardContent>
          <DaemonServiceControl compact />
        </CardContent>
      </Card>

      <div className='min-w-0'>{interception}</div>

      <UpdateSystemCard configTo={configTo} />
    </div>
  );
}
