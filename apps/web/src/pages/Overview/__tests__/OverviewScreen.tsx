import type { OverviewLinks } from '../model/Overview.links';
import { OverviewPage } from '../ui/OverviewPage';

const LINKS: OverviewLinks = {
  diagnostics: '/diagnostics',
  logs: '/logs',
  proxies: '/proxies',
  connections: '/connections',
  rules: (outbound, simple) =>
    simple
      ? { to: '/config/simple', search: { outbound }, hash: 'rules' }
      : { to: '/config', search: { target: outbound, targetKind: 'outbound' } },
  ruleSet: (set) => ({ to: '/config/rule-set', search: { set } }),
  proxy: (highlight) => ({ to: '/proxies', search: { highlight } }),
  device: (device) => ({ to: '/devices', search: { device } }),
};

export function OverviewScreen() {
  return <OverviewPage links={LINKS} />;
}
