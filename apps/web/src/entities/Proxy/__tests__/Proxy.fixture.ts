import type { ClashProvidersWire, ClashProxiesWire } from '../api/Proxy.schema';

/**
 * Proxies from a working router, taken 2026-09-10: 4 groups, 6 VLESS nodes,
 * 3 subscriptions.
 *
 * The owner's data is scrubbed: node and subscription tags are anonymized. A real domain
 * or address must not appear here: the file lives in git.
 */

export const CHECKED_AT = '2026-09-10T19:25:31.264867247Z';

/** Latency check response: a measurement of the same run as the node history. */
export const CLASH_DELAY_FIXTURE = { time: CHECKED_AT, delay: 143 };

export const CLASH_PROXIES_FIXTURE: ClashProxiesWire = {
  proxies: {
    GLOBAL: {
      type: 'Fallback',
      name: 'GLOBAL',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 143 }],
      now: 'proxy',
      all: ['proxy', 'us', 'us-fallback', 'sub-eu/eu-reality', 'sub-eu/eu-xhttp', 'direct'],
    },
    direct: { type: 'Direct', name: 'direct', udp: true, history: [] },
    proxy: {
      type: 'URLTest',
      name: 'proxy',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 143 }],
      now: 'sub-eu/eu-reality',
      all: ['sub-eu/eu-reality', 'sub-eu/eu-xhttp', 'sub-nl/nl-reality', 'sub-nl/nl-xhttp'],
    },
    us: {
      type: 'URLTest',
      name: 'us',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 609 }],
      now: 'sub-us/us-reality',
      all: ['sub-us/us-reality', 'sub-us/us-xhttp'],
    },
    'us-fallback': {
      type: 'Selector',
      name: 'us-fallback',
      udp: true,
      history: [],
      now: 'us',
      all: ['us', 'proxy'],
    },
    'sub-eu/eu-reality': {
      type: 'VLESS',
      name: 'sub-eu/eu-reality',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 143 }],
    },
    'sub-eu/eu-xhttp': {
      type: 'VLESS',
      name: 'sub-eu/eu-xhttp',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 176 }],
    },
    'sub-nl/nl-reality': {
      type: 'VLESS',
      name: 'sub-nl/nl-reality',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 854 }],
    },
    'sub-nl/nl-xhttp': {
      type: 'VLESS',
      name: 'sub-nl/nl-xhttp',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 186 }],
    },
    'sub-us/us-reality': {
      type: 'VLESS',
      name: 'sub-us/us-reality',
      udp: true,
      history: [{ time: CHECKED_AT, delay: 609 }],
    },
    'sub-us/us-xhttp': {
      type: 'VLESS',
      name: 'sub-us/us-xhttp',
      udp: true,
      // The node did not answer the check: 65535 is a failure, not a latency.
      history: [{ time: CHECKED_AT, delay: 65535 }],
    },
  },
};

export const CLASH_PROVIDERS_FIXTURE: ClashProvidersWire = {
  providers: {
    'sub-eu': {
      type: 'Proxy',
      vehicleType: 'Remote',
      name: 'sub-eu',
      updatedAt: '2026-09-10T12:27:02Z',
      subscriptionInfo: { Upload: 748287807, Download: 36519368345, Total: 0, Expire: 0 },
      proxies: [
        { type: 'VLESS', name: 'sub-eu/eu-reality', udp: true, history: [{ time: CHECKED_AT, delay: 143 }] },
        { type: 'VLESS', name: 'sub-eu/eu-xhttp', udp: true, history: [{ time: CHECKED_AT, delay: 176 }] },
      ],
    },
    'sub-nl': {
      type: 'Proxy',
      vehicleType: 'Remote',
      name: 'sub-nl',
      updatedAt: '2026-09-10T12:27:04Z',
      subscriptionInfo: { Upload: 12043221, Download: 904113355, Total: 107374182400, Expire: 1796126400 },
      proxies: [
        { type: 'VLESS', name: 'sub-nl/nl-reality', udp: true, history: [{ time: CHECKED_AT, delay: 854 }] },
        { type: 'VLESS', name: 'sub-nl/nl-xhttp', udp: true, history: [{ time: CHECKED_AT, delay: 186 }] },
      ],
    },
    'sub-us': {
      type: 'Proxy',
      vehicleType: 'Remote',
      name: 'sub-us',
      updatedAt: '2026-09-10T12:27:03Z',
      subscriptionInfo: { Upload: 91002133, Download: 4410882900, Total: 0, Expire: 0 },
      proxies: [
        { type: 'VLESS', name: 'sub-us/us-reality', udp: true, history: [{ time: CHECKED_AT, delay: 609 }] },
        { type: 'VLESS', name: 'sub-us/us-xhttp', udp: true, history: [{ time: CHECKED_AT, delay: 65535 }] },
      ],
    },
  },
};

const SERVER_A = { type: 'VLESS', name: 'server-a', udp: true, history: [{ time: CHECKED_AT, delay: 108 }] };

const SERVER_C = { type: 'VLESS', name: 'server-c', udp: true, history: [{ time: CHECKED_AT, delay: 176 }] };

export const STAND_PROXIES_FIXTURE: ClashProxiesWire = {
  proxies: {
    ...CLASH_PROXIES_FIXTURE.proxies,
    media: { type: 'Selector', name: 'media', udp: true, history: [], now: 'auto', all: ['auto'] },
    auto: { type: 'URLTest', name: 'auto', udp: true, history: [], now: 'server-a', all: ['server-a', 'server-c'] },
    'server-a': SERVER_A,
    'server-c': SERVER_C,
    'server-b': { type: 'VLESS', name: 'server-b', udp: true, history: [{ time: CHECKED_AT, delay: 176 }] },
  },
};

export const STAND_PROVIDERS_FIXTURE: ClashProvidersWire = {
  providers: {
    ...CLASH_PROVIDERS_FIXTURE.providers,
    'provider-one': {
      type: 'Proxy',
      vehicleType: 'Remote',
      name: 'provider-one',
      updatedAt: CHECKED_AT,
      proxies: [SERVER_A, SERVER_C],
    },
  },
};
