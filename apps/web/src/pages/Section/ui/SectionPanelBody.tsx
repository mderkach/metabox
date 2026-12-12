import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfigDocumentState, type GenericSection } from '@entities/Config';
import { CONFIG_NODE_ADD_NS, ConfigNodeAddForm } from '@features/Config/ConfigNodeAdd';
import { guidedProfilesForSection, type GuidedProfileId } from '@features/Config/ConfigNodeForm';
import { Button } from '@shared/ui';
import { ConfigNodeEditor, ConfigNodeMeta } from '@widgets/Config/ConfigNode';

import type { SectionPanelNode } from './SectionPanel';
import { SectionPanelGuidedAdd } from './SectionPanelGuidedAdd';

export function SectionPanelBody({
  section,
  picked,
  takenTags,
  builtTags,
  guidedProfileId,
  onGuidedProfileChange,
  onAdded,
}: {
  section: GenericSection;
  /** `null` means the add form. */
  picked: SectionPanelNode | null;
  takenTags: readonly string[];
  builtTags: readonly string[] | null;
  guidedProfileId: GuidedProfileId | null;
  onGuidedProfileChange: (profileId: GuidedProfileId | null) => void;
  onAdded: () => void;
}) {
  // The revision in the key recreates the form and editor on an update not from the user:
  // after discarding changes the field must not keep the discarded text.
  const revision = ConfigDocumentState.use.revision();

  const { t } = useTranslation(CONFIG_NODE_ADD_NS);
  const restoreFocusId = useRef<GuidedProfileId | null>(null);
  const profileButtons = useRef<Partial<Record<GuidedProfileId, HTMLButtonElement | null>>>({});
  const profiles = guidedProfilesForSection(section);
  const activeProfile =
    guidedProfileId === null ? null : (profiles.find((profile) => profile.id === guidedProfileId) ?? null);

  useLayoutEffect(
    function focusManualProfile() {
      if (guidedProfileId === null && restoreFocusId.current !== null) {
        profileButtons.current[restoreFocusId.current]?.focus();
        restoreFocusId.current = null;
      }
    },
    [guidedProfileId]
  );

  if (picked === null) {
    return activeProfile !== null ? (
      <SectionPanelGuidedAdd
        key={activeProfile.id}
        section={section}
        profile={activeProfile}
        takenTags={takenTags}
        builtTags={builtTags}
        onBack={() => {
          restoreFocusId.current = activeProfile.id;
          onGuidedProfileChange(null);
        }}
        onAdded={() => {
          onGuidedProfileChange(null);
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
          profiles.length > 0 ? (
            <div className='flex flex-col gap-2'>
              <p className='text-xs font-medium text-muted-foreground'>{t('guided.heading')}</p>
              <div className='flex flex-wrap gap-2'>
                {profiles.map((profile) => (
                  <Button
                    key={profile.id}
                    ref={(element) => {
                      profileButtons.current[profile.id] = element;
                    }}
                    type='button'
                    variant='outline'
                    className='h-auto whitespace-normal max-md:min-h-11'
                    onClick={() => {
                      onGuidedProfileChange(profile.id);
                    }}
                  >
                    {t(`guided.profiles.${profile.id}`)}
                  </Button>
                ))}
              </div>
            </div>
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
