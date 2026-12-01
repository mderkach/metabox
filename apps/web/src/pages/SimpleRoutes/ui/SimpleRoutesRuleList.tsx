import { Link } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfigDocumentStore, selectConfigCurrent, selectConfigStale } from '@entities/Config';
import { RULE_TARGET, useRuleTitle } from '@entities/Rule';
import { toRuleSetRowsFromNodes, useRuleSetCatalog, type RuleSetRow } from '@entities/RuleSet';
import { RuleCustomAddButton } from '@features/Rule/RuleCustomAdd';
import { moveRouteRule } from '@features/Rule/RuleReorder';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { Button, Card, CardContent, TABLE_HEADER } from '@shared/ui';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import type { SimpleRuleNavigation } from '../model/SimpleRoutes.links';
import { SIMPLE_RULE_COLUMNS_SERVICE, type toSimpleRoutes } from '../model/SimpleRoutes.model';
import {
  SIMPLE_RULE_GROUPS,
  simpleMoveLimit,
  simpleRuleGroup,
  type SimpleMoveLimit,
} from '../model/SimpleRoutes.order';
import { SimpleRoutesRuleFilter } from './SimpleRoutesRuleFilter';
import { SimpleRoutesRuleRow } from './SimpleRoutesRuleRow';
import { SimpleRoutesServiceSuggestions } from './SimpleRoutesServiceSuggestions';

export function SimpleRoutesRuleList({
  links,
  referenceLink,
  onOutboundChange,
  onCancelDevice,
  model,
  text,
  outbound,
  device,
}: SimpleRuleNavigation & {
  model: ReturnType<typeof toSimpleRoutes>;
  text: string;
  outbound?: string;
  device?: string;
  onCancelDevice?: () => void;
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);
  const { subject } = useRuleTitle();
  const catalog = useRuleSetCatalog();
  const sets = useMemo(() => {
    const byTag = new Map<string, RuleSetRow | null>();
    for (const set of toRuleSetRowsFromNodes(
      model.setNodes,
      model.usage,
      catalog.data ?? { providers: [] },
      new Map()
    )) {
      byTag.set(set.tag, byTag.has(set.tag) ? null : set);
    }
    return byTag;
  }, [model.setNodes, model.usage, catalog.data]);
  const [ordered, setOrdered] = useState(false);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const filterStatus = useRef<HTMLParagraphElement>(null);
  const drag = useRef<{ from: number; text: string } | null>(null);
  const [hover, setHover] = useState<{ index: number; limit: SimpleMoveLimit | null } | null>(null);
  const [notice, setNotice] = useState<{ from: number; text: string; message: string } | null>(null);
  const { ruleNodes, rules } = model;
  const tags = [
    ...new Set([
      ...model.outbounds.flatMap(({ tag }) => (tag !== undefined && tag !== '' ? [tag] : [])),
      ...rules
        .filter((rule) => rule.targetKind === RULE_TARGET.Outbound && rule.target !== '')
        .map(({ target }) => target),
      ...(outbound === undefined ? [] : [outbound]),
    ]),
  ];
  const shown = rules.filter(
    (rule) => outbound === undefined || (rule.targetKind === RULE_TARGET.Outbound && rule.target === outbound)
  );
  const entries = shown.map((rule) => ({
    rule,
    node: ruleNodes[rule.index - 1],
    group: simpleRuleGroup(rule, ruleNodes[rule.index - 1]),
  }));
  const groups = ordered
    ? [{ key: 'order' as const, entries }]
    : SIMPLE_RULE_GROUPS.map((key) => ({
        key,
        entries: entries.filter(({ group }) => group === key),
      }));

  function allowMove(from: number, to: number) {
    const state = ConfigDocumentStore.getState();
    if (
      outbound !== undefined ||
      model.duplicateKeys ||
      selectConfigStale(state) ||
      selectConfigCurrent(state) !== text
    ) {
      setNotice({ from, text, message: t('list.unsafe') });
      return false;
    }
    const limit = simpleMoveLimit(ruleNodes, from, to);
    if (limit !== null) {
      setNotice({ from, text, message: t(`list.${limit.reason}`, { index: limit.index }) });
      return false;
    }
    setNotice(null);
    return true;
  }

  function startDrag(from: number | null) {
    drag.current = from === null ? null : { from, text };
    setHover(null);
    if (from !== null) setNotice(null);
  }

  function previewMove(index: number) {
    const source = drag.current;
    if (source === null || source.text !== text) return false;
    if (source.from === index) setHover(null);
    else
      setHover((previous) =>
        previous?.index === index ? previous : { index, limit: simpleMoveLimit(ruleNodes, source.from, index) }
      );
    return true;
  }

  function release(to: number) {
    const source = drag.current;
    if (
      source?.text === text &&
      source.from !== to &&
      moveRouteRule(source.text, source.from, to, allowMove) === 'failed'
    ) {
      setNotice({ from: source.from, text, message: t('list.unsafe') });
    }
    drag.current = null;
    setHover(null);
  }

  return (
    <>
      {rules.length > 0 && (
        <>
          <details className='group text-sm'>
            <summary className='flex w-fit cursor-pointer list-none items-center gap-1 font-medium marker:content-none'>
              <ChevronDown
                aria-hidden='true'
                className='size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none'
              />
              {t('list.help')}
            </summary>
            <p className='mt-2 max-w-prose text-muted-foreground'>{t('list.explanation')}</p>
          </details>
          <div className='flex flex-wrap items-center gap-2'>
            <div role='group' aria-label={t('list.view')} className='flex flex-wrap gap-1'>
              <Button
                size='sm'
                className='max-md:min-h-11 pointer-coarse:min-h-11'
                variant={ordered ? 'outline' : 'secondary'}
                aria-pressed={!ordered}
                onClick={() => {
                  setOrdered(false);
                  setNotice(null);
                }}
              >
                {t('list.byType')}
              </Button>
              <Button
                size='sm'
                className='max-md:min-h-11 pointer-coarse:min-h-11'
                variant={ordered ? 'secondary' : 'outline'}
                aria-pressed={ordered}
                onClick={() => {
                  setOrdered(true);
                  setNotice(null);
                }}
              >
                {t('list.byOrder')}
              </Button>
            </div>
            <SimpleRoutesRuleFilter
              triggerRef={filterTrigger}
              onOutboundChange={onOutboundChange}
              tags={tags}
              outbound={outbound}
            />
          </div>
        </>
      )}
      <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm wrap-anywhere'>
        <p ref={filterStatus} role='status' tabIndex={-1} className='flex flex-wrap items-baseline gap-x-2'>
          {outbound !== undefined && <span>{t('rules.filtered', { outbound })}</span>}
          <span className='text-xs text-muted-foreground'>
            {outbound === undefined
              ? t('count.rule', { ns: SHARED_NS, count: rules.length })
              : t('list.shown', { ns: SHARED_NS, shown: shown.length, total: rules.length })}
          </span>
        </p>
        {outbound !== undefined && (
          <Link
            to={links.self}
            search={{ outbound: undefined }}
            resetScroll={false}
            className='inline-flex items-center text-primary underline underline-offset-4 max-md:min-h-11 pointer-coarse:min-h-11'
            onClick={(event) => {
              if (
                event.button === 0 &&
                !event.defaultPrevented &&
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey
              ) {
                (filterTrigger.current ?? filterStatus.current)?.focus();
              }
            }}
          >
            {t('rules.clear')}
          </Link>
        )}
        {outbound !== undefined && ordered && (
          <p className='basis-full text-muted-foreground'>{t('list.filteredOrder')}</p>
        )}
      </div>
      {ordered && model.duplicateKeys && <p className='text-sm text-muted-foreground'>{t('list.unsafe')}</p>}
      {groups.map(({ key, entries: rows }) => {
        if (rows.length === 0) return null;
        const hasServiceColumn = shown.some((rule) => model.checkTargets[rule.index - 1] !== null);
        const cardHasService = rows.some(({ rule }) => model.checkTargets[rule.index - 1] !== null);
        return (
          <Card size='sm' key={key}>
            <CardContent>
              {key !== 'order' && <h3 className='mb-1 text-sm font-semibold'>{t(`list.groups.${key}`)}</h3>}
              {cardHasService && (
                <div
                  className={cn(
                    'hidden border-b border-border pb-1.5 md:grid md:items-center md:gap-x-2',
                    SIMPLE_RULE_COLUMNS_SERVICE,
                    TABLE_HEADER
                  )}
                >
                  <span className='md:col-start-1'>{t('list.columns.rule')}</span>
                  <span className='md:col-start-2'>{t('list.columns.outbound')}</span>
                  <span className='md:col-start-4 md:justify-self-end md:text-right'>{t('checkRoute.action')}</span>
                </div>
              )}
              <ol className='divide-y divide-border'>
                {rows.map(({ rule, group, node }) => (
                  <SimpleRoutesRuleRow
                    ruleLink={links.rule}
                    diagnosticsLink={links.diagnostics}
                    checkTarget={model.checkTargets[rule.index - 1] ?? null}
                    hasServiceColumn={hasServiceColumn}
                    referenceLink={referenceLink}
                    key={model.ruleKeys[rule.index - 1]}
                    rule={rule}
                    group={group}
                    node={node}
                    subject={subject(rule)}
                    sets={sets}
                    usage={model.usage}
                    text={text}
                    outbound={outbound}
                    ordered={ordered && !model.duplicateKeys}
                    total={ruleNodes.length}
                    notice={notice?.from === rule.index && notice.text === text ? notice.message : undefined}
                    preview={hover?.index === rule.index ? hover : null}
                    onDrag={startDrag}
                    onPreview={previewMove}
                    onDrop={release}
                    allowMove={allowMove}
                  />
                ))}
              </ol>
            </CardContent>
          </Card>
        );
      })}
      {model.suggestServices ? (
        <Card size='sm'>
          <CardContent>
            <SimpleRoutesServiceSuggestions />
          </CardContent>
        </Card>
      ) : (
        shown.length === 0 && (
          <Card size='sm'>
            <CardContent>
              <p className='text-sm text-muted-foreground'>
                {t(outbound === undefined ? 'rules.empty' : 'rules.noMatches')}
              </p>
            </CardContent>
          </Card>
        )
      )}
      <div>
        <RuleCustomAddButton
          text={text}
          initialOutbound={outbound}
          initialDevice={device}
          onCancelDevice={onCancelDevice}
        />
      </div>
    </>
  );
}
