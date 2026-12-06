import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { CONFIG_SECTION, ConfigDocumentState, type GenericSection } from '@entities/Config';
import { CONFIG_NODE_ADD_NS, ConfigNodeAddForm } from '@features/Config/ConfigNodeAdd';
import { HAS_VLESS_XHTTP_FORM } from '@features/Config/ConfigNodeForm';
import { Button } from '@shared/ui';
import { ConfigNodeEditor, ConfigNodeMeta } from '@widgets/Config/ConfigNode';

import type { SectionPanelNode } from './SectionPanel';
import { SectionPanelGuidedAdd } from './SectionPanelGuidedAdd';

export function SectionPanelBody({
  section,
  picked,
  takenTags,
  builtTags,
  guided,
  onGuidedChange,
  onAdded,
}: {
  section: GenericSection;
  /** `null` means the add form. */
  picked: SectionPanelNode | null;
  takenTags: readonly string[];
  builtTags: readonly string[] | null;
  guided: boolean;
  onGuidedChange: (guided: boolean) => void;
  onAdded: () => void;
}) {
  // The revision in the key recreates the form and editor on an update not from the user:
  // after discarding changes the field must not keep the discarded text.
  const revision = ConfigDocumentState.use.revision();

  const { t } = useTranslation(CONFIG_NODE_ADD_NS);
  const restoreFocus = useRef(false);
  const profile = useRef<HTMLButtonElement>(null);
  const hasProfile = section === CONFIG_SECTION.Outbounds && HAS_VLESS_XHTTP_FORM;

  useLayoutEffect(
    function focusManualProfile() {
      if (!guided && restoreFocus.current) {
        profile.current?.focus();
        restoreFocus.current = false;
      }
    },
    [guided]
  );

  if (picked === null) {
    return guided && hasProfile ? (
      <SectionPanelGuidedAdd
        section={section}
        takenTags={takenTags}
        builtTags={builtTags}
        onBack={() => {
          restoreFocus.current = true;
          onGuidedChange(false);
        }}
        onAdded={() => {
          onGuidedChange(false);
          onAdded();
        }}
      />
    ) : (
      <ConfigNodeAddForm
        section={section}
        takenTags={takenTags}
        builtTags={builtTags}
        onAdded={onAdded}
        manualProfile={
          hasProfile ? (
            <Button
              ref={profile}
              type='button'
              variant='outline'
              className='h-auto self-start whitespace-normal max-md:min-h-11'
              onClick={() => {
                onGuidedChange(true);
              }}
            >
              {t('guided.profile')}
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <>
      <div className='flex flex-wrap items-center gap-2 empty:hidden'>
        <ConfigNodeMeta section={section} node={picked.node} name={picked.name} />
      </div>
      <ConfigNodeEditor
        key={`${String(revision)}:${String(picked.index)}`}
        section={section}
        index={picked.index}
        node={picked.node}
        name={picked.name}
        builtTags={builtTags}
      />
    </>
  );
}
