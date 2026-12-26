import type { ReactNode } from 'react';

import { UpdateSystemCard } from '@features/Update/UpdateSystem';
import type { StaticPagePath } from '@shared/lib/navigation';
import { Card, CardContent } from '@shared/ui';
import { DaemonServiceControl } from '@widgets/Daemon/DaemonService';

export function SettingsSystem({ interception, configTo }: { interception: ReactNode; configTo: StaticPagePath }) {
  return (
    <div className='grid min-w-0 items-start gap-4 @min-[100rem]/settings:grid-cols-2 @min-[100rem]/settings:grid-rows-[min-content_1fr] @min-[100rem]/settings:gap-x-6'>
      <Card className='@min-[100rem]/settings:col-start-1 @min-[100rem]/settings:row-start-1'>
        <CardContent>
          <DaemonServiceControl compact />
        </CardContent>
      </Card>

      <div className='min-w-0 @min-[100rem]/settings:col-start-2 @min-[100rem]/settings:row-span-2 @min-[100rem]/settings:row-start-1'>
        {interception}
      </div>

      <UpdateSystemCard
        configTo={configTo}
        className='@min-[100rem]/settings:col-start-1 @min-[100rem]/settings:row-start-2'
      />
    </div>
  );
}
