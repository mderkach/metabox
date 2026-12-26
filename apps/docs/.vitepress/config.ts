import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';
import {
  buildResolvedSpecGroups,
  buildSpecSidebar,
  listSpecDomains,
  listTranslatedRuDomains,
  renderSpecGroupsMarkdown,
} from './specGroups.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SPECS_DIR = path.join(REPO_ROOT, 'openspec', 'specs');
const RU_SPECS_DIR = path.join(REPO_ROOT, 'apps', 'docs', 'ru', 'specs');

const domains = listSpecDomains(SPECS_DIR);
const ruTranslated = listTranslatedRuDomains(RU_SPECS_DIR);
const enGroups = buildResolvedSpecGroups(domains, ruTranslated, 'en');
const ruGroups = buildResolvedSpecGroups(domains, ruTranslated, 'ru');

const EN_GROUPS_MARKER = '<!-- @spec-groups-en -->';
const RU_GROUPS_MARKER = '<!-- @spec-groups-ru -->';

export default defineConfig({
  base: '/metabox/',
  title: 'Metabox',
  cleanUrls: true,
  markdown: {
    config(md) {
      md.core.ruler.before('normalize', 'metabox_spec_groups', (state) => {
        if (state.src.includes(EN_GROUPS_MARKER)) {
          state.src = state.src.replaceAll(EN_GROUPS_MARKER, renderSpecGroupsMarkdown(enGroups, 'en'));
        }
        if (state.src.includes(RU_GROUPS_MARKER)) {
          state.src = state.src.replaceAll(RU_GROUPS_MARKER, renderSpecGroupsMarkdown(ruGroups, 'ru'));
        }
      });
    },
  },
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
          '/specs/': buildSpecSidebar(enGroups, 'en'),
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
          '/ru/specs/': buildSpecSidebar(ruGroups, 'ru'),
        },
      },
    },
  },
});
