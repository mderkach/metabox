import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';
import type { DefaultTheme } from 'vitepress';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SPECS_DIR = path.join(REPO_ROOT, 'openspec', 'specs');
const RU_SPECS_DIR = path.join(REPO_ROOT, 'apps', 'docs', 'ru', 'specs');

function listSpecDomains(): string[] {
  return fs
    .readdirSync(SPECS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(SPECS_DIR, entry.name, 'spec.md')))
    .map((entry) => entry.name)
    .toSorted();
}

function listTranslatedRuDomains(): Set<string> {
  if (!fs.existsSync(RU_SPECS_DIR)) {
    return new Set();
  }
  return new Set(
    fs
      .readdirSync(RU_SPECS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'index.md')
      .map((entry) => entry.name.slice(0, -'.md'.length))
  );
}

const domains = listSpecDomains();
const ruTranslated = listTranslatedRuDomains();

const enSpecItems: DefaultTheme.SidebarItem[] = domains.map((domain) => ({
  text: domain,
  link: `/specs/${domain}`,
}));

const ruTranslatedItems: DefaultTheme.SidebarItem[] = domains
  .filter((domain) => ruTranslated.has(domain))
  .map((domain) => ({
    text: domain,
    link: `/ru/specs/${domain}`,
  }));

const ruEnglishFallbackItems: DefaultTheme.SidebarItem[] = domains
  .filter((domain) => !ruTranslated.has(domain))
  .map((domain) => ({
    text: `${domain} (EN)`,
    link: `/specs/${domain}`,
  }));

export default defineConfig({
  base: '/metabox/',
  title: 'Metabox',
  cleanUrls: true,
  themeConfig: {
    socialLinks: [{ icon: 'github', link: 'https://github.com/mderkach/metabox' }],
    search: {
      provider: 'local',
      options: {
        locales: {
          ru: {
            translations: {
              button: {
                buttonText: 'Поиск',
                buttonAriaLabel: 'Поиск',
              },
              modal: {
                displayDetails: 'Показать подробный список',
                resetButtonTitle: 'Сбросить поиск',
                backButtonTitle: 'Закрыть поиск',
                noResultsText: 'По вашему запросу ничего не найдено',
                footer: {
                  selectText: 'выбрать',
                  selectKeyAriaLabel: 'enter',
                  navigateText: 'навигация',
                  navigateUpKeyAriaLabel: 'стрелка вверх',
                  navigateDownKeyAriaLabel: 'стрелка вниз',
                  closeText: 'закрыть',
                  closeKeyAriaLabel: 'esc',
                },
              },
            },
          },
        },
      },
    },
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en',
      title: 'Metabox',
      description: 'OpenWrt routing control panel documentation and specifications',
      themeConfig: {
        nav: [
          { text: 'Home', link: '/' },
          { text: 'Specifications', link: '/specs/' },
        ],
        sidebar: {
          '/specs/': [
            {
              text: 'Specifications',
              items: [{ text: 'Overview', link: '/specs/' }, ...enSpecItems],
            },
          ],
        },
      },
    },
    ru: {
      label: 'Русский',
      lang: 'ru',
      link: '/ru/',
      title: 'Metabox',
      description: 'Документация и спецификации панели маршрутизации для OpenWrt',
      themeConfig: {
        nav: [
          { text: 'Главная', link: '/ru/' },
          { text: 'Спецификации', link: '/ru/specs/' },
        ],
        outline: {
          label: 'На этой странице',
        },
        docFooter: {
          prev: 'Предыдущая страница',
          next: 'Следующая страница',
        },
        darkModeSwitchLabel: 'Оформление',
        lightModeSwitchTitle: 'Переключить на светлую тему',
        darkModeSwitchTitle: 'Переключить на тёмную тему',
        sidebarMenuLabel: 'Меню',
        returnToTopLabel: 'Наверх',
        langMenuLabel: 'Сменить язык',
        sidebar: {
          '/ru/specs/': [
            {
              text: 'Спецификации (русский перевод)',
              items: [{ text: 'Обзор', link: '/ru/specs/' }, ...ruTranslatedItems],
            },
            {
              text: 'Пока только на английском',
              collapsed: true,
              items: ruEnglishFallbackItems,
            },
          ],
        },
      },
    },
  },
});
