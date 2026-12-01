import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Dialog, DialogTrigger } from '@shared/ui';

import { RULE_CUSTOM_ADD_NS } from '../i18n/RuleCustomAdd.namespace.generated';
import { RuleCustomAddDialog } from './RuleCustomAddDialog';

export function RuleCustomAddButton({
  text,
  initialOutbound,
  initialDevice,
  ruleIndex,
  onDeviceAdded,
  onCancelDevice,
}: {
  text: string;
  initialOutbound?: string;
  initialDevice?: string;
  ruleIndex?: number;
  onDeviceAdded?: () => void;
  onCancelDevice?: () => void;
}) {
  const { t } = useTranslation(RULE_CUSTOM_ADD_NS);
  const [review, setReview] = useState<{ text: string; ruleIndex?: number; initialDevice?: string } | null>(null);
  const autoOpenedDevice = useRef<string | undefined>(undefined);
  const submitted = useRef(false);

  useEffect(
    function openInitialDeviceDialog() {
      if (ruleIndex !== undefined || initialDevice === undefined) {
        autoOpenedDevice.current = undefined;
        return;
      }

      if (autoOpenedDevice.current === initialDevice) {
        return;
      }

      autoOpenedDevice.current = initialDevice;
      setReview({ text, initialDevice });
    },
    [initialDevice, ruleIndex, text]
  );

  return (
    <Dialog
      open={review !== null}
      onOpenChange={(open) => {
        if (open) {
          submitted.current = false;
          setReview({ text, ruleIndex });
          return;
        }

        const wasDeviceFlow = review?.initialDevice !== undefined;
        setReview(null);

        if (wasDeviceFlow && !submitted.current) {
          onCancelDevice?.();
        }
        submitted.current = false;
      }}
    >
      <DialogTrigger render={<Button size='sm' variant={ruleIndex === undefined ? 'outline' : 'ghost'} />}>
        <Plus data-icon='inline-start' />
        {t(ruleIndex === undefined ? 'custom.add' : 'custom.exception')}
      </DialogTrigger>
      {review && (
        <RuleCustomAddDialog
          text={review.text}
          initialOutbound={initialOutbound}
          initialDevice={review.initialDevice}
          ruleIndex={review.ruleIndex}
          changed={text !== review.text}
          onAdded={() => {
            submitted.current = true;
            const wasDeviceFlow = review.initialDevice !== undefined;
            setReview(null);
            if (wasDeviceFlow) {
              onDeviceAdded?.();
            }
          }}
        />
      )}
    </Dialog>
  );
}
