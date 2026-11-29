import type { Locator, Page } from '@playwright/test';

import { OVERVIEW_NS } from '../../src/pages/Overview/i18n/Overview.namespace.generated.ts';
import { SHARED_NS } from '../../src/shared/i18n/Shared.namespace.generated.ts';
import { DAEMON_SERVICE_NS } from '../../src/widgets/Daemon/DaemonService/i18n/DaemonService.namespace.generated.ts';
import { translate } from '../lib/i18n.ts';

export class OverviewPage {
  readonly page: Page;
  readonly title: Locator;
  readonly header: Locator;
  readonly routingMode: Locator;
  readonly restartCore: Locator;
  readonly rates: Locator;
  readonly attention: Locator;
  readonly outbounds: Locator;
  readonly trafficShares: Locator;
  readonly trafficPeriod: Locator;

  constructor(page: Page) {
    this.page = page;
    this.title = page.getByRole('heading', { name: translate(SHARED_NS, 'section.overview'), level: 1 });
    this.header = page.locator('header').filter({ has: this.title });
    this.routingMode = this.header.getByRole('combobox', {
      name: new RegExp(translate(SHARED_NS, 'clashMode.routing')),
    });
    this.restartCore = this.header.getByRole('button', {
      name: translate(DAEMON_SERVICE_NS, 'restart.confirm'),
      exact: true,
    });
    this.rates = page.getByRole('list', { name: translate(OVERVIEW_NS, 'traffic.label') });
    this.attention = page.getByRole('region', { name: new RegExp(translate(OVERVIEW_NS, 'attention.title')) });
    this.outbounds = page.getByRole('table', { name: translate(OVERVIEW_NS, 'outbounds.title') });
    this.trafficShares = page.getByLabel(translate(OVERVIEW_NS, 'traffic.shares'));
    this.trafficPeriod = page.getByText(
      translate(OVERVIEW_NS, 'traffic.uplinkSince', { age: translate(SHARED_NS, 'unit.minute', { value: 10 }) })
    );
  }

  verdict(key: 'verdict.ok' | 'verdict.running') {
    return this.page.getByRole('status').filter({ hasText: translate(OVERVIEW_NS, key) });
  }

  async goto() {
    await this.page.goto('/overview');
  }
}
