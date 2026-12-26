import fs from 'node:fs';
import path from 'node:path';
import type { DefaultTheme } from 'vitepress';

export type DocsLocale = 'en' | 'ru';

interface LocalizedLabel {
  readonly en: string;
  readonly ru: string;
}

interface SpecGroupDefinition {
  readonly title: LocalizedLabel;
  readonly domains: readonly string[];
}

export interface ResolvedSpecItem {
  readonly domain: string;
  readonly title: string;
  readonly link: string;
  readonly translated: boolean;
}

export interface ResolvedSpecGroup {
  readonly title: string;
  readonly items: readonly ResolvedSpecItem[];
}

const DOMAIN_TITLES: Readonly<Record<string, LocalizedLabel>> = {
  access: { en: 'Access & Secret Masking', ru: 'Доступ к панели и защита секретов' },
  apply: { en: 'Safe Apply & History', ru: 'Применение и история версий' },
  'clash-api': { en: 'Clash API', ru: 'Clash API' },
  'config-editor': { en: 'Config Editor', ru: 'Редактор конфигурации' },
  connections: { en: 'Connections', ru: 'Соединения' },
  dataplane: { en: 'Traffic Interception (Dataplane)', ru: 'Перехват трафика' },
  'dev-environment': { en: 'Dev Environment', ru: 'Стенд разработки' },
  devices: { en: 'Devices', ru: 'Устройства' },
  'diagnostic-bundle': { en: 'Diagnostic Bundle', ru: 'Диагностический пакет' },
  'dns-route-alignment': { en: 'DNS & Route Alignment', ru: 'Согласование DNS и маршрутов' },
  'how-it-works': { en: 'How It Works', ru: 'Как это работает' },
  'json-editing': { en: 'JSON Editing', ru: 'Редактирование JSON' },
  localization: { en: 'Localization', ru: 'Локализация' },
  logs: { en: 'Logs', ru: 'Журнал' },
  mcp: { en: 'MCP Server', ru: 'MCP-сервер' },
  'non-functional': { en: 'Non-Functional Requirements', ru: 'Нефункциональные требования' },
  'outbound-metadata': { en: 'Outbound Metadata', ru: 'Имена выходов и обычная задержка' },
  overview: { en: 'Overview', ru: 'Обзор' },
  panel: { en: 'Panel Shell', ru: 'Оболочка панели' },
  proxies: { en: 'Proxies', ru: 'Прокси и подписки' },
  'route-explanation': { en: 'Route Explanation', ru: 'Объяснение маршрута' },
  'routing-rules': { en: 'Routing Rules', ru: 'Правила маршрутизации' },
  'rule-sets': { en: 'Rule Sets', ru: 'Сеты правил' },
  service: { en: 'Routing Service', ru: 'Служба ядра и демон' },
  'service-route-diagnostics': {
    en: 'Service Route Diagnostics',
    ru: 'Диагностика маршрута сервиса',
  },
  settings: { en: 'Settings', ru: 'Настройки' },
  setup: { en: 'Setup & Updates', ru: 'Первичная настройка и обновления' },
  'simple-routes': { en: 'Simple Routes', ru: 'Простые маршруты' },
};

const SPEC_GROUPS: readonly SpecGroupDefinition[] = [
  {
    title: { en: 'Routing & Traffic', ru: 'Маршрутизация и трафик' },
    domains: [
      'simple-routes',
      'routing-rules',
      'rule-sets',
      'dns-route-alignment',
      'proxies',
      'outbound-metadata',
      'devices',
    ],
  },
  {
    title: { en: 'Config & Safe Apply', ru: 'Конфигурация и безопасное применение' },
    domains: ['config-editor', 'json-editing', 'apply'],
  },
  {
    title: { en: 'Monitoring & Diagnostics', ru: 'Мониторинг и диагностика' },
    domains: ['overview', 'connections', 'route-explanation', 'logs', 'service-route-diagnostics', 'diagnostic-bundle'],
  },
  {
    title: { en: 'System, Dataplane & Access', ru: 'Система, перехват и доступ' },
    domains: ['dataplane', 'service', 'clash-api', 'access', 'settings', 'setup', 'mcp'],
  },
  {
    title: {
      en: 'Panel Shell, Localization & Quality',
      ru: 'Оболочка панели, локализация и качество',
    },
    domains: ['panel', 'how-it-works', 'localization', 'non-functional', 'dev-environment'],
  },
];

const FALLBACK_GROUP_TITLE: LocalizedLabel = {
  en: 'Other',
  ru: 'Остальное',
};

export function listSpecDomains(specsDir: string): string[] {
  return fs
    .readdirSync(specsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(specsDir, entry.name, 'spec.md')))
    .map((entry) => entry.name)
    .toSorted();
}

export function listTranslatedRuDomains(ruSpecsDir: string): Set<string> {
  if (!fs.existsSync(ruSpecsDir)) {
    return new Set();
  }
  return new Set(
    fs
      .readdirSync(ruSpecsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'index.md')
      .map((entry) => entry.name.slice(0, -'.md'.length))
  );
}

function resolveItem(domain: string, locale: DocsLocale, ruTranslated: ReadonlySet<string>): ResolvedSpecItem {
  const title = DOMAIN_TITLES[domain]?.[locale] ?? domain;
  if (locale === 'en') {
    return {
      domain,
      title,
      link: `/specs/${domain}`,
      translated: true,
    };
  }
  const translated = ruTranslated.has(domain);
  return {
    domain,
    title,
    link: translated ? `/ru/specs/${domain}` : `/specs/${domain}`,
    translated,
  };
}

export function buildResolvedSpecGroups(
  domains: readonly string[],
  ruTranslated: ReadonlySet<string>,
  locale: DocsLocale
): ResolvedSpecGroup[] {
  const available = new Set(domains);
  const placed = new Set<string>();
  const groups: ResolvedSpecGroup[] = [];

  for (const group of SPEC_GROUPS) {
    const items: ResolvedSpecItem[] = [];
    for (const domain of group.domains) {
      if (available.has(domain)) {
        placed.add(domain);
        items.push(resolveItem(domain, locale, ruTranslated));
      }
    }
    if (items.length > 0) {
      groups.push({
        title: group.title[locale],
        items,
      });
    }
  }

  const remaining = domains.filter((domain) => !placed.has(domain));
  if (remaining.length > 0) {
    groups.push({
      title: FALLBACK_GROUP_TITLE[locale],
      items: remaining.map((domain) => resolveItem(domain, locale, ruTranslated)),
    });
  }

  return groups;
}

export function buildSpecSidebar(groups: readonly ResolvedSpecGroup[], locale: DocsLocale): DefaultTheme.SidebarItem[] {
  const overviewItem: DefaultTheme.SidebarItem =
    locale === 'en'
      ? { text: 'Specifications', items: [{ text: 'Overview', link: '/specs/' }] }
      : { text: 'Спецификации', items: [{ text: 'Обзор', link: '/ru/specs/' }] };

  return [
    overviewItem,
    ...groups.map((group) => ({
      text: group.title,
      items: group.items.map((item) => ({
        text: locale === 'ru' && !item.translated ? `${item.title} (EN)` : item.title,
        link: item.link,
      })),
    })),
  ];
}

export function renderSpecGroupsMarkdown(groups: readonly ResolvedSpecGroup[], locale: DocsLocale): string {
  return groups
    .map((group) => {
      const lines = group.items.map((item) => {
        if (locale === 'en') {
          return `- [${item.title} (\`${item.domain}\`)](${item.link})`;
        }
        if (item.translated) {
          return `- [${item.title} (\`${item.domain}\`)](${item.link}) — [английский оригинал](/specs/${item.domain})`;
        }
        return `- [${item.title} (\`${item.domain}\`) (EN)](${item.link})`;
      });
      return `## ${group.title}\n\n${lines.join('\n')}`;
    })
    .join('\n\n');
}
