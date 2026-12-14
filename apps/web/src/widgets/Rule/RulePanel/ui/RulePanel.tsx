import { Link } from '@tanstack/react-router';
import { FileCode2, X } from 'lucide-react';
import {
  Activity,
  startTransition,
  useMemo,
  useRef,
  useState,
  ViewTransition,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import { ConfigDocumentState } from '@entities/Config';
import { useRuleTitle, type RuleRow } from '@entities/Rule';
import { actionOutsideForm, RuleEditForm } from '@features/Rule/RuleEdit';
import { RuleRawEditor } from '@features/Rule/RuleRaw';
import { SHARED_NS } from '@shared/i18n';
import { useFocusReturn } from '@shared/lib/useFocusReturn';
import { cn } from '@shared/lib/utils';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  ConfigFieldTargetContext,
  SECTION_HEADING,
  SURFACE,
  SURFACE_HEAD,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type ConfigFieldTargetResolver,
  type JsonRevealTarget,
} from '@shared/ui';

import { RULE_PANEL_NS } from '../i18n/RulePanel.namespace.generated';
import { RulePanelConditions } from './RulePanelConditions';

const TAB = {
  Form: 'form',
  Raw: 'raw',
} as const;

/**
 * Rule panel: the form and the same node as text. The title is the rule
 * name or its label from the content; the number goes under it.
 *
 * A node the schema did not accept gets no form at all — it is shown
 * as a raw block with a mark and is edited only as text.
 *
 * `sheet` — the panel stands inside a sheet on top of the list: the sheet holds the frame and focus,
 * and the panel title becomes its title.
 */
export function RulePanel({
  id,
  rule,
  node,
  recognized,
  outbounds,
  ruleSets,
  actions = null,
  sheet = false,
  inline = false,
  onCreate,
  onClose,
  onFallbackFocus,
}: {
  id?: string;
  rule: RuleRow;
  node: unknown;
  recognized: boolean;
  outbounds: string[];
  /** Rule set tags of the document: the form picks the rule's rule sets from them. */
  ruleSets: string[];
  /** Actions on the rule: header, before the close button. */
  actions?: ReactNode;
  sheet?: boolean;
  /** Expanded directly below its row in the rule list. */
  inline?: boolean;
  /**
   * The rule is not in the document yet: the form creates it here on the first
   * condition. Until then there is no node to show as text.
   */
  onCreate?: (node: Record<string, unknown>, name: string) => void;
  onClose: () => void;
  onFallbackFocus?: () => void;
}) {
  const { t } = useTranslation(RULE_PANEL_NS);
  const { title: titleOf } = useRuleTitle();
  const creating = onCreate !== undefined;
  const title = creating ? t('titleNew', { index: rule.index }) : titleOf(rule);
  const number = t('rule.numbered', { ns: SHARED_NS, index: rule.index });
  const formlessAction = actionOutsideForm(node);
  const formable = recognized && formlessAction === null;
  const [tab, setTab] = useState<string>(formable ? TAB.Form : TAB.Raw);
  const [formVersion, setFormVersion] = useState(0);
  const [revealTarget, setRevealTarget] = useState<JsonRevealTarget | null>(null);
  const revealSeq = useRef(0);
  const activeTab = formable ? tab : TAB.Raw;
  // Keyed by revision, not by the node: the form writes on every keystroke and would lose focus.
  const revision = ConfigDocumentState.use.revision();
  const headingRef = useFocusReturn<HTMLHeadingElement>(onFallbackFocus);

  const targetResolver = useMemo<ConfigFieldTargetResolver | null>(
    () =>
      creating
        ? null
        : {
            resolveTarget(targetPath, sourcePath) {
              return {
                kind: 'json',
                open() {
                  revealSeq.current += 1;
                  setRevealTarget({
                    id: revealSeq.current,
                    targetPath: targetPath.split('.'),
                    sourcePath: sourcePath?.split('.'),
                  });
                  startTransition(() => {
                    setTab(TAB.Raw);
                  });
                },
              };
            },
          },
    [creating]
  );

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      onClose();
    }
  }

  function resetForm() {
    setFormVersion((version) => version + 1);
  }

  function onTabChange(nextTab: string) {
    startTransition(() => {
      setTab(nextTab);
    });
  }

  const Container = inline ? 'section' : 'aside';

  return (
    // Escape closes the panel: a handler on the container is a common pattern for
    // panels and dialogs, an interactive role on aside/section is not needed for it.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see above
    <Container
      id={id}
      aria-label={title}
      onKeyDown={onKeyDown}
      className={cn(
        'flex min-h-0 min-w-0 flex-col overflow-hidden',
        inline
          ? 'relative border-b border-border bg-muted before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-selected-edge motion-safe:animate-in motion-safe:fade-in motion-reduce:animate-none md:pl-12'
          : !sheet && ['w-full max-w-md shrink-0 max-lg:max-h-[70vh]', SURFACE]
      )}
    >
      <header
        className={cn(
          'flex items-start gap-x-2.5 gap-y-2',
          inline ? 'border-b border-border px-3.5 py-2.5 sm:px-4' : SURFACE_HEAD
        )}
      >
        <div className='flex min-w-0 grow flex-col gap-1.5'>
          {sheet ? (
            <SheetTitle className={cn(SECTION_HEADING, 'wrap-anywhere')}>{title}</SheetTitle>
          ) : (
            <h2
              ref={headingRef}
              tabIndex={-1}
              className={cn(
                '-mx-1.5 -my-0.5 rounded-md px-1.5 py-0.5 wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                SECTION_HEADING,
                inline && 'scroll-mt-2 scroll-mb-20'
              )}
            >
              {title}
            </h2>
          )}
          {!creating && title !== number && <p className='text-xs text-muted-foreground'>{number}</p>}
          {!recognized && (
            <Badge variant='outline' className='h-auto min-h-5 max-w-full whitespace-normal'>
              {t('rule.uncovered', { ns: SHARED_NS })}
            </Badge>
          )}
        </div>
        {actions !== null && <div className='flex shrink-0 items-center gap-0.5'>{actions}</div>}
        <Button
          variant='outline'
          size='icon-sm'
          aria-label={t('action.closePanel', { ns: SHARED_NS })}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>

      <div
        className={cn(
          'flex min-h-0 min-w-0 grow flex-col gap-4',
          inline ? 'p-3.5 sm:p-4' : 'overflow-y-auto p-4',
          (sheet || inline) && 'has-[[data-token-suggestions-open]]:pb-72'
        )}
      >
        <div className={cn('flex min-w-0 flex-col gap-4', inline && 'w-full max-w-3xl')}>
          {!creating && <RulePanelConditions rule={rule} />}
          {creating && <p className='text-sm text-pretty text-muted-foreground'>{t('creating')}</p>}

          {!recognized && (
            <Alert>
              <AlertTitle>{t('unknown.title')}</AlertTitle>
              <AlertDescription>{t('unknown.description')}</AlertDescription>
            </Alert>
          )}

          {recognized && formlessAction !== null && (
            <p className='text-sm text-pretty text-muted-foreground'>
              {t('formlessAction', { action: formlessAction })}
            </p>
          )}

          <ConfigFieldTargetContext value={targetResolver}>
            <Tabs value={activeTab} onValueChange={onTabChange}>
              <div className='flex flex-wrap items-center gap-2'>
                <TabsList variant='line'>
                  <TabsTrigger value={TAB.Form} disabled={!formable}>
                    {t('tab.form')}
                  </TabsTrigger>
                  {!creating && <TabsTrigger value={TAB.Raw}>JSON</TabsTrigger>}
                </TabsList>

                {!creating && (
                  <Link
                    to='/config/raw'
                    search={{ rule: rule.index }}
                    className='ml-auto inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11'
                  >
                    <FileCode2 aria-hidden='true' className='size-3.5 shrink-0' />
                    {t('openInRaw')}
                  </Link>
                )}
              </div>

              {/* Both views stay mounted under Activity while editing so switching preserves entered text and validation state. */}
              <TabsContent value={TAB.Form} keepMounted className='pt-3'>
                <Activity mode={activeTab === TAB.Form ? 'visible' : 'hidden'}>
                  <ViewTransition enter='fade-in' exit='fade-out' default='none'>
                    {formable && (
                      <RuleEditForm
                        key={`${String(revision)}:${String(formVersion)}`}
                        rule={rule}
                        outbounds={outbounds}
                        ruleSets={ruleSets}
                        onCreate={onCreate}
                      />
                    )}
                  </ViewTransition>
                </Activity>
              </TabsContent>

              {!creating && (
                <TabsContent value={TAB.Raw} keepMounted className='pt-3'>
                  <Activity mode={activeTab === TAB.Raw ? 'visible' : 'hidden'}>
                    <ViewTransition enter='fade-in' exit='fade-out' default='none'>
                      <RuleRawEditor
                        key={revision}
                        index={rule.index}
                        node={node}
                        onReplace={resetForm}
                        active={activeTab === TAB.Raw}
                        revealTarget={revealTarget}
                      />
                    </ViewTransition>
                  </Activity>
                </TabsContent>
              )}
            </Tabs>
          </ConfigFieldTargetContext>
        </div>
      </div>
    </Container>
  );
}
