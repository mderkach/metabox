import type { ReactNode } from 'react';

import { NODE_REGISTRY, registryOfSection, type GenericSection } from '@entities/Config';

import { ConfigNodeAddDivider } from './ConfigNodeAddDivider';
import { ConfigNodeAddLink } from './ConfigNodeAddLink';
import { ConfigNodeAddManual } from './ConfigNodeAddManual';

/**
 * Creates a typed registry node with minimal fields (or a required override template / share link)
 * to keep diffs clean. Validates against `takenTags` and marks types missing from `builtTags`.
 */
export function ConfigNodeAddForm({
  section,
  takenTags,
  builtTags,
  onAdded,
  manualProfile,
}: {
  section: GenericSection;
  takenTags: readonly string[];
  builtTags: readonly string[] | null;
  /** The node went into the draft: its tag. */
  onAdded?: (tag: string) => void;
  manualProfile?: ReactNode;
}) {
  const registry = registryOfSection(section);

  if (registry === null) {
    return null;
  }

  if (registry !== NODE_REGISTRY.Outbound) {
    if (manualProfile === undefined) {
      return (
        <ConfigNodeAddManual
          section={section}
          registry={registry}
          takenTags={takenTags}
          builtTags={builtTags}
          onAdded={onAdded}
        />
      );
    }

    return (
      <div className='flex flex-col gap-5'>
        {manualProfile}
        <ConfigNodeAddDivider />
        <ConfigNodeAddManual
          section={section}
          registry={registry}
          takenTags={takenTags}
          builtTags={builtTags}
          secondary
          onAdded={onAdded}
        />
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-5'>
      <ConfigNodeAddLink section={section} takenTags={takenTags} onAdded={onAdded} />
      <ConfigNodeAddDivider />
      {manualProfile}
      <ConfigNodeAddManual
        section={section}
        registry={registry}
        takenTags={takenTags}
        builtTags={builtTags}
        secondary
        onAdded={onAdded}
      />
    </div>
  );
}
