import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { ConfigDocumentState } from '@entities/Config';
import { ConnectionStore } from '@entities/Connection';
import { makeConnectionsSnapshot } from '@entities/Connection/__tests__/Connection.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';

import { RuleEditForm } from '../ui/RuleEditForm';
import { draftRule, loadRule } from './RuleEditForm.fixture';

const VIDEO = 'video.cdn.example.org';
const AUDIO = 'audio.cdn.example.org';
const LIVE = 'live.cdn.example.org';
const EXISTING = 'existing.example.org';
const LONG = `video.${'international-delivery-'.repeat(2)}singapore.cdn.example.org`;

function snapshot(hosts: string[]) {
  const sample = makeConnectionsSnapshot(hosts.length);

  return {
    ...sample,
    connections: sample.connections.map((connection, index) => ({
      ...connection,
      id: hosts[index],
      host: hosts[index],
    })),
  };
}

const fields = [
  { key: 'domain', label: 'Домен' },
  { key: 'domain_suffix', label: 'Домен с поддоменами' },
] as const;

describe('domain suggestions in the rule form', () => {
  beforeEach(() => {
    worker.use(...createDeviceHandlers());
  });
  afterEach(() => {
    ConnectionStore.getState().reset();
  });

  it.each(fields)('filters, chooses and edits a complete name in $key', async ({ key, label }) => {
    const rule = loadRule({ [key]: ['EXISTING.example.org.'], outbound: 'direct' });
    ConnectionStore.getState().apply(snapshot([`${VIDEO}:443`, `${VIDEO.toUpperCase()}.:80`, AUDIO, EXISTING, LONG]));
    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct']} ruleSets={[]} />);

    const field = screen.getByRole('combobox', { name: new RegExp(`^${label}$`) });
    await userEvent.click(field);
    const list = await screen.findByRole('listbox', { name: `${label}: подсказки` });
    expect(within(list).getAllByRole('option', { name: VIDEO })).toHaveLength(1);
    expect(within(list).queryByRole('option', { name: EXISTING })).not.toBeInTheDocument();
    await userEvent.type(field, 'video.cdn');
    expect(within(list).getAllByRole('option')).toHaveLength(1);
    await userEvent.keyboard('{ArrowDown}{Enter}{Escape}');
    expect(draftRule()).toEqual({ [key]: ['EXISTING.example.org.', VIDEO], outbound: 'direct' });

    await userEvent.keyboard('{Backspace}');
    expect(field).toHaveValue(VIDEO);
    await userEvent.clear(field);
    await userEvent.type(field, 'manual.example.net{Enter}');
    expect(draftRule()).toEqual({ [key]: ['EXISTING.example.org.', 'manual.example.net'], outbound: 'direct' });
  });

  it('keeps a search fragment out of the draft until explicitly confirmed', async () => {
    const rule = loadRule({ domain: [EXISTING], outbound: 'direct' });
    ConnectionStore.getState().apply(snapshot([VIDEO, AUDIO]));
    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct']} ruleSets={[]} />);

    const field = screen.getByRole('combobox', { name: /^Домен$/ });
    await userEvent.type(field, 'video');
    expect(await screen.findByRole('option', { name: VIDEO })).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.keyboard('{Escape}');
    await userEvent.tab();
    expect(field).toHaveValue('video');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.click(field);
    await userEvent.keyboard('{Enter}');
    expect(draftRule()).toEqual({ domain: [EXISTING, 'video'], outbound: 'direct' });

    await userEvent.keyboard('{Backspace}');
    await userEvent.clear(field);
    await userEvent.type(field, 'manual.example.net');
    expect(draftRule()).toEqual({ domain: [EXISTING, 'video'], outbound: 'direct' });
    await userEvent.keyboard('{Enter}');
    expect(draftRule()).toEqual({ domain: [EXISTING, 'manual.example.net'], outbound: 'direct' });
  });

  it('holds the highlighted host and typed text across snapshots, then reads a new snapshot', async () => {
    const rule = loadRule({ domain_suffix: [EXISTING], outbound: 'direct' });
    ConnectionStore.getState().apply(snapshot([VIDEO, AUDIO]));
    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct']} ruleSets={[]} />);

    const field = screen.getByRole('combobox', { name: 'Домен с поддоменами' });
    await userEvent.click(field);
    await userEvent.type(field, 'video');
    await userEvent.keyboard('{ArrowDown}');
    const highlighted = field.getAttribute('aria-activedescendant');
    expect(highlighted).toBeTruthy();
    act(() => {
      ConnectionStore.getState().apply(snapshot([LIVE, AUDIO]));
    });

    expect(field).toHaveFocus();
    expect(field).toHaveValue('video');
    expect(field).toHaveAttribute('aria-activedescendant', highlighted);
    expect(screen.getByRole('option', { name: VIDEO })).toBeVisible();
    await userEvent.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}');
    expect(field).toHaveValue('');
    expect(screen.getByRole('option', { name: VIDEO })).toBeVisible();
    expect(screen.queryByRole('option', { name: LIVE })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.tab();
    await userEvent.click(field);
    expect(await screen.findByRole('option', { name: LIVE })).toBeVisible();
    expect(screen.queryByRole('option', { name: VIDEO })).not.toBeInTheDocument();
  });

  it.each([false, true])('keeps manual input when the source is empty or invalidated (%s)', async (invalidated) => {
    const rule = loadRule({ domain: [EXISTING], outbound: 'direct' });
    const store = ConnectionStore.getState();
    store.apply(snapshot(invalidated ? [VIDEO] : []));
    if (invalidated) store.invalidateSnapshot();
    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct']} ruleSets={[]} />);

    const field = screen.getByRole('combobox', { name: /^Домен$/ });
    await userEvent.click(field);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.type(field, 'manual.example.net{Enter}');
    await waitFor(() => {
      expect(draftRule()).toEqual({ domain: [EXISTING, 'manual.example.net'], outbound: 'direct' });
    });
  });
});
