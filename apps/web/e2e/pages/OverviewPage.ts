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
  readonly controlMenu: Locator;
  readonly restartCoreItem: Locator;
  readonly rates: Locator;
  readonly attention: Locator;
  readonly outbounds: Locator;
  readonly trafficShares: Locator;
  readonly trafficPeriod: Locator;
  readonly stoppedRegion: Locator;
  readonly serviceStatus: Locator;
  readonly readings: Locator;
  readonly internetHelpTrigger: Locator;
  readonly internetHelpPopover: Locator;

  constructor(page: Page) {
    this.page = page;
    this.title = page.getByRole('heading', { name: translate(SHARED_NS, 'section.overview'), level: 1 });
    this.header = page.locator('header').filter({ has: this.title });
    this.routingMode = this.header.getByRole('combobox', {
      name: new RegExp(translate(SHARED_NS, 'clashMode.routing')),
    });
    this.controlMenu = this.header.getByRole('button', {
      name: translate(OVERVIEW_NS, 'control.menu'),
      exact: true,
    });
    this.restartCoreItem = page.getByRole('menuitem', {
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
    this.stoppedRegion = page.getByRole('region', { name: translate(OVERVIEW_NS, 'stopped.title') });
    this.serviceStatus = page.getByRole('region', { name: translate(OVERVIEW_NS, 'status.label') });
    this.readings = page.getByRole('region', { name: translate(OVERVIEW_NS, 'readings.title') });
    this.internetHelpTrigger = page.getByRole('button', {
      name: translate(OVERVIEW_NS, 'traffic.internetHelpLabel'),
      exact: true,
    });
    this.internetHelpPopover = page.getByRole('dialog', {
      name: translate(OVERVIEW_NS, 'traffic.internetHelpLabel'),
    });
  }

  verdict(key: 'verdict.ok' | 'verdict.running' | 'verdict.stopped') {
    return this.page.getByRole('status').filter({ hasText: translate(OVERVIEW_NS, key) });
  }

  outboundRow(name: string | RegExp): Locator {
    return this.outbounds.getByRole('row', { name });
  }

  async goto() {
    await this.page.goto('/overview');
  }
}
