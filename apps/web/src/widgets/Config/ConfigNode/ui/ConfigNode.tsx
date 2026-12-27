import { useId } from 'react';

import type { GenericSection } from '@entities/Config';

import { ConfigNodeEditor } from './ConfigNodeEditor';
import { ConfigNodeMeta } from './ConfigNodeMeta';

/** Inline editor for single-object config sections (`ntp`, `experimental`); renders bare without outer card chrome. */
export function ConfigNode({
  section,
  node,
  name,
}: {
  section: GenericSection;
  /** The node as is, from the text; `undefined` means the section is absent from the file. */
  node: unknown;
  name: string;
}) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className='flex flex-col gap-2 px-4 py-3'>
      <header className='flex flex-wrap items-center gap-2'>
        <h2 id={headingId} className='font-mono text-sm'>
          {name}
        </h2>
        <ConfigNodeMeta section={section} node={node} name={name} />
      </header>

      <ConfigNodeEditor section={section} index={0} node={node} name={name} />
    </section>
  );
}
