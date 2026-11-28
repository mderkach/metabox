import type { OverviewLinks } from '../model/Overview.links';
import { OverviewPage } from '../ui/OverviewPage';

const LINKS: OverviewLinks = {
  diagnostics: '/diagnostics',
  logs: '/logs',
  proxies: '/proxies',
  connections: '/connections',
};

export function OverviewScreen() {
  return <OverviewPage links={LINKS} />;
}
