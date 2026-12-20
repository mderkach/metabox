// @vitest-environment jsdom
import { server } from '@test/server';
import { describe, expect, it } from 'vitest';

import { applyConfig } from '@entities/Config';

import { DAEMON_ENDPOINT } from '../api/Daemon.endpoints';
import { DaemonStatusSchema } from '../api/Daemon.schema';
import { RECOVERY_FIXTURE } from './Daemon.fixture';
import { createStatefulDaemonHandlers } from './Daemon.handlers';

const COMMENTED = '{\n  // TV through VPN\n  "log": {},\n}\n';
const ENVELOPE_TYPE = 'application/vnd.metabox.apply+json';

describe('mock subscription recovery', () => {
  it('returns the recorded event in status until dismissal', async () => {
    server.use(...createStatefulDaemonHandlers(undefined, RECOVERY_FIXTURE));

    const status = await fetch(DAEMON_ENDPOINT.status());
    expect(DaemonStatusSchema.parse(await status.json()).recovery).toEqual(RECOVERY_FIXTURE);

    const dismissed = await fetch(DAEMON_ENDPOINT.recovery(), { method: 'DELETE' });
    expect(dismissed.status).toBe(204);
    expect(await dismissed.text()).toBe('');

    const next = await fetch(DAEMON_ENDPOINT.status());
    expect(DaemonStatusSchema.parse(await next.json())).not.toHaveProperty('recovery');
  });
});

async function post(body: string, contentType = 'application/json'): Promise<Response> {
  return fetch(new URL(DAEMON_ENDPOINT.apply(), window.location.origin).href, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body,
  });
}

describe('mock POST /api/apply', () => {
  it('takes the panel request with comments and a trailing comma', async () => {
    server.use(...createStatefulDaemonHandlers());

    await expect(applyConfig({ text: COMMENTED, base: null })).resolves.toMatchObject({ phase: 'awaiting_confirm' });
  });

  it('takes an envelope whose config is a commented object', async () => {
    server.use(...createStatefulDaemonHandlers());

    await expect(
      applyConfig({ text: COMMENTED, base: null, lists: { put: { 'my.json': '{}' }, remove: [], base: null } })
    ).resolves.toMatchObject({ phase: 'awaiting_confirm' });
  });

  it.each([
    ['a config sent through JSON.stringify', JSON.stringify(COMMENTED), 'config_not_object'],
    ['a bare array', '[]', 'config_not_object'],
    ['a bare number', '1', 'config_not_object'],
    ['an empty body', '', 'config_not_object'],
    ['text that is not JSON at all', 'abc', 'config_not_object'],
    ['an object with a syntax error', '{"log":', 'config_not_json'],
    ['a commented object with a syntax error', '{\n  // log\n  "log": {\n}', 'config_not_json'],
  ])('rejects %s with 400 and its code', async (_name, body, code) => {
    server.use(...createStatefulDaemonHandlers());

    const response = await post(body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
  });

  it.each([
    ['a quoted config', JSON.stringify({ config: JSON.stringify(COMMENTED) })],
    ['an array config', JSON.stringify({ config: '[]' })],
    ['no config field', JSON.stringify({ lists: {} })],
    ['a body that is not an object', '[]'],
  ])('rejects an envelope with %s', async (_name, body) => {
    server.use(...createStatefulDaemonHandlers());

    expect((await post(body, ENVELOPE_TYPE)).status).toBe(400);
  });
});
