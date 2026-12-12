import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ConfigDocumentStore,
  readSectionNodes,
  readSubscriptionTagReservations,
  selectConfigCurrent,
  type GenericSection,
} from '@entities/Config';
import { CONFIG_NODE_ADD_NS, useNodeInsert } from '@features/Config/ConfigNodeAdd';
import { ConfigNodeForm, type GuidedProfile } from '@features/Config/ConfigNodeForm';
import { showQueryError } from '@shared/api';
import { isRecord } from '@shared/lib/isRecord';
import { Button } from '@shared/ui';

export function SectionPanelGuidedAdd({
  section,
  profile,
  takenTags,
  builtTags,
  onBack,
  onAdded,
}: {
  section: GenericSection;
  profile: GuidedProfile;
  takenTags: readonly string[];
  builtTags: readonly string[] | null;
  onBack: () => void;
  onAdded?: (tag: string) => void;
}) {
  const { t } = useTranslation(CONFIG_NODE_ADD_NS);
  const [preset] = useState(() => profile.preset());
  const insert = useNodeInsert(section);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(function focusNodeName() {
    panel.current?.querySelector('input')?.focus({ preventScroll: true });
  }, []);

  function isTagTaken(tag: string) {
    const text = selectConfigCurrent(ConfigDocumentStore.getState()) ?? '{}';

    return (
      takenTags.includes(tag) ||
      readSubscriptionTagReservations(text, section, undefined, Reflect.get(preset, 'type')).includes(tag) ||
      readSectionNodes(text, section).some((node) => isRecord(node) && node.tag === tag)
    );
  }

  function add(node: Record<string, unknown>, tag: string) {
    const finalized = profile.finalizeInsert === undefined ? node : profile.finalizeInsert(node);

    if (!insert(finalized)) {
      showQueryError({ showError: true, errorMessageKey: 'toast.config.edit.failed' }, null);

      return;
    }

    onAdded?.(tag);
  }

  return (
    <div ref={panel} className='flex min-w-0 flex-col gap-4'>
      <Button type='button' size='sm' variant='ghost' className='self-start max-md:min-h-11' onClick={onBack}>
        {t('guided.back')}
      </Button>
      <p className='text-sm font-semibold'>{t(`guided.profiles.${profile.id}`)}</p>
      <ConfigNodeForm
        registry={profile.registry}
        node={preset}
        builtTags={builtTags}
        guidedProfile={profile}
        creation={{ submitLabel: t('guided.stage'), isTagTaken, onInsert: add }}
      />
    </div>
  );
}
