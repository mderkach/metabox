import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { registryOfSection, type GenericSection } from '@entities/Config';
import { matchGuidedProfile, type GuidedProfileId } from '@features/Config/ConfigNodeForm';
import { isRecord } from '@shared/lib/isRecord';
import { ConfigNodePanel, ConfigNodePanelSheet } from '@widgets/Config/ConfigNodePanel';

import { SECTION_NS } from '../i18n/Section.namespace.generated';
import { SectionPanelActions } from './SectionPanelActions';
import { SectionPanelBody } from './SectionPanelBody';

export interface SectionPanelNode {
  index: number;
  node: unknown;
  name: string;
}

/**
 * The section panel: the add form or the picked node with its form, text and
 * delete button. `sheet` puts it into a sheet on top of the list, where `open`
 * slides it in and out; beside the list the page mounts it only while open.
 */
export function SectionPanel({
  section,
  picked,
  takenTags,
  builtTags,
  sheet = false,
  open = true,
  onClose,
  onAdded,
  onDeleted,
  onStep,
}: {
  section: GenericSection;
  /** `null` means the add form. */
  picked: SectionPanelNode | null;
  takenTags: readonly string[];
  builtTags: readonly string[] | null;
  sheet?: boolean;
  open?: boolean;
  onClose: () => void;
  onAdded: () => void;
  onDeleted: () => void;
  /** Opens the neighbouring node: the arrow keys on the panel title. */
  onStep?: (step: 1 | -1) => void;
}) {
  const { t } = useTranslation(SECTION_NS);
  const title = picked === null ? t('add.title') : picked.name;
  const [guidedProfileId, setGuidedProfileId] = useState<GuidedProfileId | null>(null);
  const registry = registryOfSection(section);
  const bounded =
    picked === null
      ? guidedProfileId !== null
      : registry !== null && isRecord(picked.node) && matchGuidedProfile(registry, picked.node) !== null;

  function close() {
    setGuidedProfileId(null);
    onClose();
  }

  return sheet ? (
    <ConfigNodePanelSheet
      open={open}
      title={title}
      fitContent={picked === null}
      bounded={bounded}
      actions={
        picked === null ? undefined : <SectionPanelActions section={section} picked={picked} onDeleted={onDeleted} />
      }
      onClose={close}
    >
      <SectionPanelBody
        section={section}
        picked={picked}
        takenTags={takenTags}
        builtTags={builtTags}
        guidedProfileId={guidedProfileId}
        onGuidedProfileChange={setGuidedProfileId}
        onAdded={onAdded}
      />
    </ConfigNodePanelSheet>
  ) : (
    <ConfigNodePanel
      key={picked?.index ?? 'add'}
      title={title}
      bounded={bounded}
      actions={
        picked === null ? undefined : <SectionPanelActions section={section} picked={picked} onDeleted={onDeleted} />
      }
      onClose={close}
      onStep={picked === null ? undefined : onStep}
    >
      <SectionPanelBody
        section={section}
        picked={picked}
        takenTags={takenTags}
        builtTags={builtTags}
        guidedProfileId={guidedProfileId}
        onGuidedProfileChange={setGuidedProfileId}
        onAdded={onAdded}
      />
    </ConfigNodePanel>
  );
}
