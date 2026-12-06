import { describe, expect, it } from 'vitest';

import { connectionDomainKey, connectionDomains } from '../model/Connection.domains';

describe('domains from the active snapshot', () => {
  it('offers the full destination name and ranks each name by its newest connection', () => {
    expect(
      connectionDomains([
        { host: 'z.cdn.example.org:443', startedAt: 90 },
        { host: 'a.cdn.example.org:80', startedAt: 90 },
        { host: 'VIDEO.cdn.example.org.:443', startedAt: 100 },
        { host: 'video.cdn.example.org:80', startedAt: 1 },
        { host: '例子.example.org:443', startedAt: Number.NaN },
      ])
    ).toEqual(['video.cdn.example.org', 'a.cdn.example.org', 'z.cdn.example.org', '例子.example.org']);
    expect(connectionDomainKey('.VIDEO.cdn.example.org.')).toBe('.video.cdn.example.org');
  });

  it('ignores addresses and missing or invalid hosts', () => {
    const addresses = ['192.0.2.1:443', '[2001:db8::1]:443', '2001:db8::1', '', ':443', 'a/b.example', '123.45'];
    expect(connectionDomains(addresses.map((host) => ({ host, startedAt: 0 })))).toEqual([]);
  });

  it('takes the newest 50 distinct domains from a full snapshot', () => {
    const rows = Array.from({ length: 5000 }, (_, index) => ({
      host: `host-${String(index)}.example.org`,
      startedAt: index,
    }));
    const domains = connectionDomains(rows);

    expect(domains).toHaveLength(50);
    expect(domains.at(0)).toBe('host-4999.example.org');
    expect(domains.at(-1)).toBe('host-4950.example.org');
  });
});
