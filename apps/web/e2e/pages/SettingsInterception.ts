import type { Locator, Page } from '@playwright/test';

import { APP_NS } from '../../src/app/i18n/App.namespace.generated.ts';
import { DATAPLANE_SETTINGS_NS } from '../../src/features/Dataplane/DataplaneSettings/i18n/DataplaneSettings.namespace.generated.ts';
import { DEVICE_ROUTE_NS } from '../../src/features/Device/DeviceRoute/i18n/DeviceRoute.namespace.generated.ts';
import { SHARED_NS } from '../../src/shared/i18n/Shared.namespace.generated.ts';
import { translate } from '../lib/i18n.ts';

export class SettingsInterception {
  readonly page: Page;
  readonly region: Locator;
  readonly edit: Locator;
  readonly enabled: Locator;
  readonly dns: Locator;
  readonly review: Locator;
  readonly preview: Locator;
  readonly reviewTitle: Locator;
  readonly start: Locator;
  readonly cancel: Locator;
  readonly keep: Locator;
  readonly progress: Locator;
  readonly rolledBack: Locator;
  readonly retry: Locator;
  readonly failedRollback: Locator;
  readonly unreachable: Locator;

  constructor(page: Page) {
    this.page = page;
    const text = (key: string) => translate(DATAPLANE_SETTINGS_NS, key);
    this.region = page.getByRole('region', { name: text('title'), exact: true });
    this.edit = this.region.getByRole('button', { name: text('edit'), exact: true });
    this.enabled = this.region.getByRole('switch', { name: text('enabled'), exact: true });
    this.dns = this.region.getByRole('switch', { name: text('dns'), exact: true });
    this.review = this.region.getByRole('button', { name: text('review'), exact: true });
    this.preview = page.getByRole('dialog', { name: text('reviewTitle'), exact: true });
    this.reviewTitle = this.preview.getByRole('heading', { name: text('reviewTitle'), exact: true });
    this.start = this.preview.getByRole('button', { name: text('apply'), exact: true });
    this.retry = this.region.getByRole('button', { name: translate(SHARED_NS, 'source.retry'), exact: true });
    this.cancel = this.region.getByRole('button', { name: text('cancel'), exact: true });
    this.progress = page.getByRole('region', { name: translate(DEVICE_ROUTE_NS, 'bar.label') });
    this.keep = this.progress.getByRole('button', { name: translate(DEVICE_ROUTE_NS, 'bar.submit') });
    this.failedRollback = this.progress.getByText(translate(DEVICE_ROUTE_NS, 'failure.reason.rollback_failed'), {
      exact: true,
    });
    this.unreachable = page.getByText(translate(APP_NS, 'banner.unreachable'), { exact: true });
    this.rolledBack = this.progress.getByText(translate(DEVICE_ROUTE_NS, 'failure.rolledBack'), { exact: true });
  }

  async goto() {
    await this.page.goto('/settings');
  }

  savedNetwork(device: string) {
    return this.region.getByRole('checkbox', { name: device, exact: true });
  }

  network(name: string, device: string) {
    return this.region.getByRole('checkbox', { name: `${name} · ${device}`, exact: true });
  }
}
