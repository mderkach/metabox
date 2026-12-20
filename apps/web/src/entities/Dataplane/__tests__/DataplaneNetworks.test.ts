// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { server } from '@test/server';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { API_FAILURE } from '@shared/api';

import { DATAPLANE_ENDPOINT } from '../api/Dataplane.endpoints';
import { getDataplaneOptions } from '../api/Dataplane.query';
import { getDataplaneNetworksOptions } from '../api/DataplaneNetworks.query';
import { DataplaneNetworksSchema } from '../api/DataplaneNetworks.schema';
import { toDataplaneNetworks } from '../model/DataplaneNetworks.adapter';
import { toDataplaneNetworkChoices } from '../model/DataplaneNetworks.model';
import { DATAPLANE_FIXTURE } from './Dataplane.fixture';
import { DATAPLANE_NETWORKS_FIXTURE } from './DataplaneNetworks.fixture';

describe('dataplane network inventory', () => {
  it('selects the L3 device, merges aliases and does not offer uplink or loopback', () => {
    const choices = toDataplaneNetworkChoices(toDataplaneNetworks(DATAPLANE_NETWORKS_FIXTURE), []);
    expect(choices.find((choice) => choice.device === 'br-guest.20')).toMatchObject({
      name: 'guest',
      baseDevice: 'br-guest',
      aliases: ['visitors', 'guest-alias'],
      unavailableReason: null,
    });
    expect(choices.filter((choice) => choice.device === 'br-guest.20')).toHaveLength(1);
    expect(choices.map((choice) => choice.device)).not.toContain('eth1');
    expect(choices.map((choice) => choice.device)).not.toContain('lo');
  });

  it('discloses unknown, inactive and unresolved entries without allowing additions', () => {
    const choices = toDataplaneNetworkChoices(toDataplaneNetworks(DATAPLANE_NETWORKS_FIXTURE), []);
    expect(choices.find((choice) => choice.name === 'unclassified')?.unavailableReason).toBe('unknown');
    expect(choices.find((choice) => choice.name === 'offline')?.unavailableReason).toBe('inactive');
    expect(choices.find((choice) => choice.name === 'unresolved')?.unavailableReason).toBe('unresolved');
  });

  it('preserves saved missing, uplink and unknown names without changing the saved list', () => {
    const saved = ['custom-link', 'eth1', 'eth2.30'];
    const choices = toDataplaneNetworkChoices(toDataplaneNetworks(DATAPLANE_NETWORKS_FIXTURE), saved);
    expect(choices.find((choice) => choice.device === 'custom-link')?.unavailableReason).toBe('missing');
    expect(choices.find((choice) => choice.device === 'eth1')?.unavailableReason).toBe('missing');
    expect(choices.find((choice) => choice.device === 'eth2.30')?.unavailableReason).toBe('unknown');
    expect(saved).toEqual(['custom-link', 'eth1', 'eth2.30']);
  });

  it('does not turn a conflicting device alias into a selectable local network', () => {
    const local = toDataplaneNetworks(DATAPLANE_NETWORKS_FIXTURE)[0];
    expect(
      toDataplaneNetworkChoices([local, { ...local, name: 'uncertain', role: 'unknown' }], [])[0].unavailableReason
    ).toBe('unknown');
    expect(toDataplaneNetworkChoices([local, { ...local, name: 'uplink', role: 'uplink' }], [])).toEqual([]);
  });

  it('validates the wire shape including role and unresolved device values', () => {
    expect(DataplaneNetworksSchema.safeParse(DATAPLANE_NETWORKS_FIXTURE).success).toBe(true);
    expect(
      DataplaneNetworksSchema.safeParse({
        networks: [{ ...DATAPLANE_NETWORKS_FIXTURE.networks[0], role: 'guessed-lan' }],
      }).success
    ).toBe(false);
    expect(
      DataplaneNetworksSchema.safeParse({ networks: [{ ...DATAPLANE_NETWORKS_FIXTURE.networks[0], aliases: null }] })
        .success
    ).toBe(false);
  });

  it('decodes at the query boundary and leaves model reads independent of discovery failure', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    server.use(
      http.get(DATAPLANE_ENDPOINT.networks(), () => HttpResponse.json({ networks: false })),
      http.get(DATAPLANE_ENDPOINT.dataplane(), () =>
        HttpResponse.json(DATAPLANE_FIXTURE, { headers: { ETag: 'saved' } })
      )
    );
    await expect(client.query(getDataplaneNetworksOptions())).rejects.toMatchObject({ kind: API_FAILURE.Schema });
    await expect(client.query(getDataplaneOptions())).resolves.toMatchObject({
      body: DATAPLANE_FIXTURE,
      etag: 'saved',
    });
    client.clear();
  });

  it('fetches and caches the authenticated inventory endpoint response', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    let requests = 0;
    server.use(
      http.get(DATAPLANE_ENDPOINT.networks(), () => {
        requests++;
        return HttpResponse.json(DATAPLANE_NETWORKS_FIXTURE);
      })
    );
    await expect(client.query(getDataplaneNetworksOptions())).resolves.toEqual(DATAPLANE_NETWORKS_FIXTURE);
    await expect(client.query(getDataplaneNetworksOptions())).resolves.toEqual(DATAPLANE_NETWORKS_FIXTURE);
    expect(requests).toBe(1);
    client.clear();
  });
});
