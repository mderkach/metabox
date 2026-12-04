import type { Locator, Page } from '@playwright/test';

import { RULE_EDIT_NS } from '../../src/features/Rule/RuleEdit/i18n/RuleEdit.namespace.generated.ts';
import { EDITOR_NS } from '../../src/pages/Editor/i18n/Editor.namespace.generated.ts';
import { SHARED_NS } from '../../src/shared/i18n/Shared.namespace.generated.ts';
import { RULE_TABLE_NS } from '../../src/widgets/Rule/RuleTable/i18n/RuleTable.namespace.generated.ts';
import { translate } from '../lib/i18n.ts';

export class ConfigPage {
  readonly page: Page;
  readonly rules: Locator;
  readonly ruleName: Locator;
  readonly ruleAction: Locator;
  readonly ruleOutbound: Locator;
  readonly ruleActionWarning: Locator;
  readonly confirmRuleAction: Locator;
  readonly ruleSearch: Locator;
  readonly ruleStatus: Locator;
  readonly deviceFacetTrigger: Locator;
  readonly deviceFacetList: Locator;
  readonly deviceFacetSearch: Locator;
  readonly targetFacetTrigger: Locator;
  readonly targetFacetList: Locator;
  readonly facetReset: Locator;

  constructor(page: Page) {
    this.page = page;
    this.rules = page.getByRole('table', { name: translate(RULE_TABLE_NS, 'label') });
    this.ruleName = page.getByLabel(translate(RULE_EDIT_NS, 'field.name.label'), { exact: true });
    this.ruleAction = this.rules.getByRole('combobox', { name: translate(RULE_EDIT_NS, 'field.action.label') });
    this.ruleOutbound = this.rules.getByRole('combobox', { name: translate(RULE_EDIT_NS, 'field.outbound.label') });
    this.ruleActionWarning = this.rules.getByRole('alert');
    this.confirmRuleAction = this.rules.getByRole('button', { name: translate(RULE_EDIT_NS, 'actionChange.confirm') });
    this.ruleSearch = page.getByRole('textbox', { name: translate(EDITOR_NS, 'search.label'), exact: true });
    this.ruleStatus = page.getByRole('main').getByRole('status');
    const devicesLabel = translate(EDITOR_NS, 'devices.label');
    const targetsLabel = translate(EDITOR_NS, 'targets.label');
    this.deviceFacetTrigger = page.getByRole('button', { name: new RegExp(`^${devicesLabel}(:|$)`) });
    this.deviceFacetList = page.getByRole('listbox', { name: devicesLabel, exact: true });
    this.deviceFacetSearch = page.getByRole('textbox', {
      name: translate(SHARED_NS, 'facet.searchLabel', { facet: devicesLabel }),
      exact: true,
    });
    this.targetFacetTrigger = page.getByRole('button', { name: new RegExp(`^${targetsLabel}(:|$)`) });
    this.targetFacetList = page.getByRole('listbox', { name: targetsLabel, exact: true });
    this.facetReset = page.getByRole('button', { name: translate(SHARED_NS, 'facet.reset'), exact: true });
  }

  async goto() {
    await this.page.goto('/config');
  }

  /** `title` is what the row shows for the rule: its name, or `<conditions> → <target>` without one. */
  ruleRow(title: string, index: number): Locator {
    const name = translate(RULE_TABLE_NS, 'row.label', { title, index });

    return this.rules.getByRole('button', { name, exact: true });
  }

  /** The row of a rule the draft changed: its name says so after the number. */
  editedRuleRow(title: string, index: number): Locator {
    const name = `${translate(RULE_TABLE_NS, 'row.label', { title, index })}, ${translate(RULE_TABLE_NS, 'row.edited')}`;

    return this.rules.getByRole('button', { name, exact: true });
  }

  async openRule(title: string, index: number) {
    await this.ruleRow(title, index).click();
  }

  /** The chip field of a rule condition by its key, such as `source_ip_cidr`. */
  conditionField(condition: string): Locator {
    return this.page.getByRole('combobox', {
      name: translate(RULE_EDIT_NS, `condition.${condition}.label`),
      exact: true,
    });
  }

  conditionSuggestions(condition: string): Locator {
    const label = translate(RULE_EDIT_NS, `condition.${condition}.label`);

    return this.page.getByRole('listbox', { name: translate(SHARED_NS, 'tokenInput.suggestions', { label }) });
  }

  conditionIncompleteFooter(): Locator {
    return this.page.getByText(translate(SHARED_NS, 'tokenInput.enterIncomplete'), { exact: true });
  }

  conditionPickFooter(value: string): Locator {
    const text = translate(SHARED_NS, 'tokenInput.enterPick', { value }).replaceAll(/<\/?value>/g, '');

    return this.page.getByText(text, { exact: true });
  }

  conditionChips(condition: string): Locator {
    const label = translate(RULE_EDIT_NS, `condition.${condition}.label`);

    return this.page.getByRole('list', { name: translate(SHARED_NS, 'tokenInput.values', { label }) });
  }
}
