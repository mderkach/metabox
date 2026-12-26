[English](./Development.md) · **Русский**

# Разработка

Как собрать metabox из исходников, поднять стенд и прогнать проверки. Как прислать изменение — в [`CONTRIBUTING.ru.md`](../CONTRIBUTING.ru.md). Релизы и другие задачи мейнтейнера — в [`Maintaining.ru.md`](./Maintaining.ru.md).

## Быстрый старт

```sh
pnpm install
make dev-mock
```

`pnpm install` ставит зависимости и git-хуки. `make dev-mock` запускает дев-сервер Vite на тестовых данных (моках): панель работает без роутера, демона и sing-box. Откройте адрес, который напечатает Vite.

## Общий harness для агентов

Правила и требования общие для клиентов: корневой и проектные `AGENTS.md`, `docs/PRD.md`, спеки поведения в `openspec/specs/` и гайды проектов. Claude Code, Codex и Antigravity получают одни и те же правила, навыки и MCP-серверы. У каждого из них одно место; клиент, который не умеет читать оттуда, получает ссылку или сгенерированную копию:

| Что            | Где лежит                                        | Claude Code                                                                         | Codex                                                          | Antigravity                                                     |
| -------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------- |
| Правила        | `AGENTS.md`, корневой и проектные                | `CLAUDE.md` импортирует его                                                         | читает сам                                                     | читает сам                                                      |
| Личные правила | `AGENTS.local.md`, корневой и проектные, вне git | правило в `AGENTS.md`; `@AGENTS.local.md` в парном `CLAUDE.local.md` подгружает его | правило в `AGENTS.md` велит агенту прочитать его               | правило в `AGENTS.md` велит агенту прочитать его                |
| Навыки         | `.agents/skills/`                                | ссылки в `.claude/skills/`                                                          | читает сам                                                     | читает сам                                                      |
| MCP-серверы    | [`.mcp.json`](../.mcp.json)                      | читает сам                                                                          | `[mcp_servers.*]` в `.codex/config.toml`, пишет `make harness` | `.agents/plugins/metabox/mcp_config.json`, пишет `make harness` |

Чтобы изменить MCP-сервер, правьте `.mcp.json`, запустите `make harness` и закоммитьте три файла вместе. `make harness-check` выполняется на pre-push и в CI: он прогоняет тесты генератора и падает при расхождении с `.mcp.json`, отсутствии `SKILL.md` или рабочей ссылки в `.claude/skills/` у навыка из `.agents/skills/`, а также при битой ссылке или якоре из проектного `AGENTS.md`. Навыки в `.agents/skills/` делятся на три группы: собственные (`create-adr`, `frontend-lint`), сгенерированные (`openspec-*`, обновляются через `pnpm openspec update`) и импортированные/адаптированные, чьё происхождение зафиксировано в [`skills-lock.json`](../skills-lock.json) (`skills-lock.json` хранит происхождение, а не идентичность после локальных правок). Навыки, которым нужен Claude, лежат только в `.claude/skills/`.

Перед работой с интерфейсом используйте таблицу в [`apps/web/AGENTS.md`](../apps/web/AGENTS.md): она ведёт к дизайн-системе и нужным гайдам. Проверки линтерных правил выполняются в Node-проекте `tooling`; обычный `pnpm --filter web test` уже включает его. Для работы только с этими правилами: `pnpm --filter web exec vitest run --project tooling`.

После обновления ветки сверьте номера ADR. Разрешения, авторизация и хуки остаются механизмами конкретного клиента; совпадение деклараций MCP не доказывает доступность сервера. Установка плагинов и изменение пользовательских настроек не входят в общий harness.

OpenSpec, инструмент, который хранит спеки и изменения в работе, стоит dev-зависимостью: запускается как `pnpm --silent openspec <команда>`. Скрипт выключает его анонимную телеметрию использования, которая по умолчанию включена; в CI она выключается сама. Чтобы выключить её и для вызовов в обход скрипта, один раз выполните `pnpm --silent openspec config set telemetry.enabled false`: настройка хранится в пользовательском конфиге OpenSpec, а не в репозитории.

## Claude Code

Claude Code читает [`CLAUDE.md`](../CLAUDE.md) (импортирует `AGENTS.md`), [`.mcp.json`](../.mcp.json) напрямую и общие навыки через ссылки в `.claude/skills/`. Разрешения инструментов и запреты на правку сгенерированных файлов лежат в [`.claude/settings.json`](../.claude/settings.json).

Задайте `CONTEXT7_API_KEY` в игнорируемом `.claude/settings.local.json`:

```json
{ "env": { "CONTEXT7_API_KEY": "your-key" } }
```

Чтобы корневой или проектный `AGENTS.local.md` подгружался автоматически, добавьте `@AGENTS.local.md` в парный `CLAUDE.local.md` (игнорируется правилом `*.local.*` в `.gitignore`).

## Codex

Откройте репозиторий или его worktree в Codex либо запустите `codex` из корня. Codex читает корневой и проектные `AGENTS.md` напрямую. Доверие к проекту позволяет загрузить [`.codex/config.toml`](../.codex/config.toml); выбор модели и плагинов остаётся в пользовательских настройках.

`make harness` генерирует таблицы `[mcp_servers.*]` из [`.mcp.json`](../.mcp.json). Настройки над таблицами правятся вручную. Playwright и Chrome DevTools запускаются через `pnpx` с `@latest`, поэтому Node.js и `pnpx` должны быть в PATH процесса Codex. Chrome DevTools запускает установленный Chrome при первом вызове инструмента, которому нужен браузер.

Передайте ключ Context7 процессу Codex в переменной `CONTEXT7_API_KEY`. Сгенерированная настройка `bearer_token_env_var` сама добавляет префикс `Bearer`. Задайте переменную перед запуском `codex` или настольного приложения. Экспорт в терминале действует только на процессы, запущенные из этого терминала.

После изменения конфигурации через `make harness` откройте новый чат Codex в той же доверенной рабочей копии. Из неё проверьте список серверов и настройку авторизации Context7:

```sh
codex mcp list
codex mcp get context7
```

Чтобы проверить соединение в новом чате, вызовите `resolve-library-id` в Context7 для React, `browser_tabs` в Playwright с `action: list` и `list_pages` в Chrome DevTools. Проверьте, что список навыков совпадает с каталогами общих навыков в `.agents/skills/`.

По умолчанию Codex использует `workspace-write` и запрашивает разрешения по необходимости. Список разрешённых команд и запреты Claude на отдельные инструменты не переносятся в Codex: эта конфигурация не обеспечивает эквивалентный запрет чтения секретных файлов или редактирования сгенерированных файлов. Соблюдайте [правила репозитория](../AGENTS.md), храните учётные данные вне worktree и используйте генераторы. Существующие Git-хуки продолжают проверять подготовленные изменения. Управляемые политики разрешений и явные настройки клиента могут дополнительно ограничивать доступ.

Хук сессии OMC и wiki Claude требуют своего плагина. Эта конфигурация их не устанавливает. OMX остаётся необязательным пользовательским инструментом; его сценарии CLI/tmux требуют соответствующего окружения. Настройка проекта работает и с нативными инструментами Codex. Сам Codex `AGENTS.local.md` не загружает; корневой `AGENTS.md` велит агенту прочитать корневой файл в начале сессии и проектный — при работе в папке проекта. Подробности: [конфигурация Codex](https://learn.chatgpt.com/docs/config-file/config-basic), [MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) и [навыки](https://learn.chatgpt.com/docs/build-skills).

## Antigravity

Откройте репозиторий или его worktree в Antigravity. Клиент находит корневой и проектные `AGENTS.md`, общие навыки в `.agents/skills/` и плагин рабочего пространства в [`.agents/plugins/metabox/`](../.agents/plugins/metabox/plugin.json). Плагин подключает общие MCP-серверы в этой рабочей копии.

[`mcp_config.json`](../.agents/plugins/metabox/mcp_config.json) пишет `make harness` из [`.mcp.json`](../.mcp.json). Playwright и Chrome DevTools используют `pnpx` с `@latest`, поэтому Node.js и `pnpx` должны быть в `PATH` процесса Antigravity; Chrome DevTools запускает установленный Chrome при первом вызове браузерного инструмента. При включении плагина Antigravity запрашивает `CONTEXT7_API_KEY` и добавляет к ключу префикс `Bearer` из сгенерированного заголовка.

1. Скопируйте API-ключ из [личного кабинета Context7](https://context7.com/dashboard).
2. Включите плагин рабочего пространства `metabox` в интерактивном CLI (`/plugin` → **Installed** → `metabox`) или в Antigravity App (**Customizations → Installed**, если отображаются плагины рабочего пространства).
3. Вставьте сырой ключ в поле `CONTEXT7_API_KEY` и сохраните — Antigravity хранит его вне репозитория.
4. В новой сессии проверьте `metabox_context7` (`resolve-library-id` для React), `metabox_playwright` (`browser_tabs` с `action: list`), `metabox_chrome-devtools` (`list_pages`) и совпадение списка навыков с каталогами в `.agents/skills/`.

Ключ нужен для включения MCP-серверов плагина. [Настройка учётных данных MCP в Antigravity](https://antigravity.google/docs/plugins/#mcp-tools-and-credential-setup)

Сам Antigravity `AGENTS.local.md` не загружает; корневой `AGENTS.md` велит агенту прочитать корневой файл в начале сессии и проектный — при работе в папке проекта.

Список разрешённых команд и запреты Claude на чтение и правку файлов из `.claude/settings.json` не переносятся в Antigravity: соблюдайте [правила репозитория](../AGENTS.md), храните учётные данные вне worktree и используйте генераторы для сгенерированных файлов. Git-хуки продолжают проверять изменения при коммите и push. Команды, записанные в синтаксисе Claude или Codex (`/os:*`, `$openspec-*`, `/impeccable *`), соответствуют одноимённым навыкам; независимое ревью интерфейса запускайте через субагента.

## Устройство репозитория

Монорепозиторий. Каждый проект держит в своей папке код, манифест, правила (`AGENTS.md`) и гайды. Сборку связывает [`Makefile`](../Makefile), JS-пакеты — pnpm-воркспейс.

| Проект           | Папка              | Что это                                                                   |
| ---------------- | ------------------ | ------------------------------------------------------------------------- |
| Демон `metaboxd` | `apps/metaboxd/`   | Go, модуль `metabox`. Владеет файлами конфига и раздаёт встроенную панель |
| Фронтенд         | `apps/web/`        | Vite и React, пакет pnpm-воркспейса. Собирается внутрь бинаря демона      |
| Генератор схемы  | `tools/schemagen/` | Go, отдельный модуль. Строит схему конфига по коду sing-box-extended      |

Остальное: стенд — в `.devcontainer/`, файлы пакета для роутера — в `apps/metaboxd/package/`, CI — в `.github/workflows/`.

## Что нужно

- Go — версия в [`.go-version`](../.go-version).
- Node.js и pnpm — поля `engines` и `packageManager` в [`package.json`](../package.json).
- Docker — для стенда и сборки пакета. Пакет собирается apk-tools 3, которые работают только в контейнере.

Git-хуки: их ставит `pnpm install` через скрипт `prepare` в `package.json`; `make hooks` ставит их заново.

Go-модуля в корне репозитория нет. Сборка, генерация и линт Go идут через `make` из корня. Тесты демона можно запускать и напрямую: `cd apps/metaboxd && go test ./...`.

## Команды

Чтобы увидеть все цели Make с пояснениями, выполните `make help` из корня репозитория.

Сборка и генерация:

| Команда              | Что делает                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make daemon`        | собирает панель и демон под текущую машину в `dist/metaboxd`                                                                                                |
| `make daemon-device` | собирает панель и демон под роутер (`linux/arm64`, без cgo) в `dist/metaboxd-linux-arm64`                                                                   |
| `make daemon-target` | собирает демон внутри dev-контейнера; на macOS `make daemon` даёт darwin-бинарь                                                                             |
| `make package`       | собирает пакет `dist/metaboxd.apk`                                                                                                                          |
| `make schema`        | перегенерирует схему конфига и каталог полей панели в `apps/web/src/shared/api/`, а также справочник MCP в `apps/metaboxd/internal/mcp/fields.generated.go` |
| `make schema-daemon` | перепечатывает контракт демона для панели в `apps/web/src/shared/api/daemon.generated.ts`                                                                   |
| `make clean`         | удаляет `dist/`, сборку фронта и скопированную в демон статику                                                                                              |

Фронтенд без стенда:

| Команда         | Что делает                                     |
| --------------- | ---------------------------------------------- |
| `make dev`      | дев-сервер Vite с уже запущенным демоном       |
| `make dev-mock` | дев-сервер на моках: демон и sing-box не нужны |

Проверки:

| Команда             | Что делает                           |
| ------------------- | ------------------------------------ |
| `make test`         | тесты демона, генератора и фронтенда |
| `make lint`         | golangci-lint по обоим Go-модулям    |
| `pnpm lint`         | oxlint по всему репозиторию          |
| `pnpm format`       | oxfmt по всему репозиторию           |
| `pnpm format:check` | проверка формата без правки          |
| `make hooks`        | ставит git-хуки заново               |

`pnpm lint` запускается только из корня: плагин Tailwind ищет конфиг фронта от текущего каталога. Полный список проверок перед коммитом — в [`CONTRIBUTING.ru.md`](../CONTRIBUTING.ru.md#проверки-перед-коммитом).

Схема конфига генерируется по версии sing-box-extended, закреплённой в блоке `replace` файла `tools/schemagen/go.mod`. Как обновляется эта версия — в [`Maintaining.ru.md`](./Maintaining.ru.md#обновления-sing-box-extended).

## Стенд

Стенд — OpenWrt в контейнере. В нём работают procd, sing-box и панель, поставленная из пакета, и есть проводная, гостевая и внешняя сети ([ADR-0023](./adr/ADR-0023-build-the-bench-from-the-device-firmware.md)).

На стенде панель слушает порт 8080, на роутере — 8088. Свой порт стенд задаёт в `.devcontainer/target/files/etc/config/metabox`.

| Команда                      | Что делает                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `make stand-base`            | собирает базу стенда из образа прошивки BPI-R4 с downloads.openwrt.org                                               |
| `make up`                    | поднимает стенд; панель на `http://localhost:8080`, Clash API на 9090; на Linux-хосте на `http://192.168.210.2:9090` |
| `make up-dev`                | то же плюс дев-сервер Vite с HMR на 5173                                                                             |
| `make down`                  | останавливает стенд                                                                                                  |
| `make stand-reset`           | возвращает конфиг sing-box стенда к эталону из образа                                                                |
| `make sh`, `make target-sh`  | shell в dev-контейнере и в контейнере OpenWrt                                                                        |
| `make apply-check`           | прогоняет цикл Apply на стенде                                                                                       |
| `make reach-check`           | проверяет, что панель отвечает из локальных сетей стенда и не отвечает из внешней                                    |
| `make dataplane-check`       | проверяет перехват трафика LAN; нужен privileged-контейнер и ядро с tproxy                                           |
| `make update-rollback-check` | проверяет оба пути отката обновлений ядра и `metaboxd` на запущенном стенде OpenWrt                                  |

На Linux-хосте запрос на опубликованный порт 9090 приходит на стенд со шлюза гостевой сети, адреса внутри гостевой подсети, и файрвол стенда отклоняет его, как запрос гостевого клиента ([ADR-0083](./adr/ADR-0083-close-the-bench-guest-zone-like-a-router-guest-network.md)); Clash API отвечает на адресе проводной сети и из dev-контейнера.

Переменные стенда задаются в `.devcontainer/.env`. Файл не коммитится. Его читают и docker compose, и `make`, поэтому `make package` собирает пакет под ту же архитектуру, на которой работает стенд. Без `.env` стенд собирается на публичном образе OpenWrt — так же, как в CI.

| Переменная           | Значение по умолчанию                       | Зачем                                                                   |
| -------------------- | ------------------------------------------- | ----------------------------------------------------------------------- |
| `METABOX_BASE_IMAGE` | `openwrt/rootfs:aarch64_generic-25.12.4`    | база стенда; после `make stand-base` — `metabox/openwrt-device:latest`  |
| `DEVICE_IMAGE_URL`   | релизный образ BPI-R4 с filogic             | образ устройства, из которого `make stand-base` берёт корневую ФС       |
| `DAEMON_BINARY`      | `dist/metaboxd-linux-arm64`                 | бинарь, из которого собирается пакет                                    |
| `OPENWRT_PLATFORM`   | `linux/aarch64_generic`                     | платформа образа: у публичного rootfs она нестандартная и задаётся явно |
| `PKG_VERSION`        | из `VERSION`: `0.1.0-rc.2` → `0.1.0_rc2-r0` | версия пакета: пре-релиз semver apk пишет суффиксом `_rcN`              |
| `PKG_ARCH`           | пусто — архитектура базового образа         | архитектура пакета; релиз задаёт роутерную `aarch64_cortex-a53`         |
| `APK_SIGN_KEY`       | пусто — пакет без подписи                   | путь к приватному ключу, которым подписывается пакет                    |

`PKG_ARCH` и `APK_SIGN_KEY` читает только `make`. Их задаёт релиз, стенд собирается без них.

Релиз sing-box-extended, который ставится на стенд, не переменная: версия и sha256 каждой архитектуры закреплены в [`sing-box-extended.sha256`](../sing-box-extended.sha256) — файле формата `sha256sum`. Dockerfile стенда скачивает пакет под архитектуру базы и проверяет его `sha256sum -c`; `metaboxd` зависит от `sing-box-extended` этой версии или новее. [`install.sh`](../install.sh) хранит ту же версию и хеш для роутера литералами, а `make singbox-pin-check` (его же запускает CI) падает, если они расходятся с файлом.

### Проверка `install.sh`

Запускайте скрипт в контейнере из образа устройства, не на роутере. В контейнере нет procd, поэтому каталоги блокировок создайте заранее. Скрипт ставит форк и `metaboxd` из опубликованного фида:

```sh
make stand-base
docker run -d --name install-check --platform linux/aarch64_generic -v "$PWD/install.sh:/install.sh:ro" metabox/openwrt-device:latest sleep 3600
docker exec install-check sh -c 'mkdir -p /var/lock /var/run && sh /install.sh --lang ru'
```

Второй запуск сделайте после `docker exec install-check /etc/init.d/sing-box enable`: скрипт должен сообщить о включённой службе форка и без терминала вместо обычной подсказки о запуске напечатать команды остановки. С терминалом (`docker exec -it`) он спросит, прежде чем выключать службу. Контейнер удаляется командой `docker rm -f install-check`.

### Тест HTTP Apply на стенде CI

Интеграционная джоба CI также запускает `go test -tags integration -run TestApplyHTTPOnEphemeralBench -count=1 -v -timeout 5m .` из `apps/metaboxd` против своего одноразового стенда. Тест проверяет HTTP Apply, подтверждение, отказ без записи, откат по таймеру, перезапуск демона и прерванную запись.

Нужны `CI=true` и `METABOX_EPHEMERAL_BENCH=1`: тест меняет конфиг и перезапускает демон, поэтому на своём стенде его не включайте. `make apply-check` остаётся независимой проверкой окружения. Контейнерные тесты не подтверждают восстановление после отключения питания и `fsync` каталога на overlayfs роутера ([ADR-0067](./adr/ADR-0067-test-http-apply-on-the-disposable-ci-bench.md)).

## Пакет для роутера

`make package` собирает пакет той же стадией Docker, что ставит панель на стенд, поэтому они не могут разойтись.

Архитектура пакета берётся из базового образа стенда. Она должна совпадать с `/etc/apk/arch` на роутере, иначе apk пакет не поставит. Для роутеров mediatek/filogic (`aarch64_cortex-a53`) сначала соберите базу из образа прошивки. Без `METABOX_BASE_IMAGE` пакет соберётся под `aarch64_generic`.

```sh
pnpm install
make stand-base
make package METABOX_BASE_IMAGE=metabox/openwrt-device:latest
```

Версия пакета берётся из файла [`VERSION`](../VERSION) в semver: `0.1.0-rc.2` становится `0.1.0_rc2-r0` ([ADR-0050](./adr/ADR-0050-version-releases-by-semver-and-derive-the-apk-version.md)).

Скопируйте на роутер `dist/metaboxd.apk` и пакет [sing-box-extended](https://github.com/shtorm-7/sing-box-extended/releases) той же архитектуры. У dropbear на OpenWrt нет sftp-сервера, поэтому `scp` нужен с `-O`:

```sh
scp -O dist/metaboxd.apk sing-box-extended_1.14.10-extended-2.7.6_openwrt_aarch64_cortex-a53.apk root@192.168.1.1:/tmp/
```

На роутере (так же и при обновлении):

```sh
apk add --allow-untrusted /tmp/sing-box-extended_*.apk /tmp/metaboxd.apk
```

`--allow-untrusted` нужен, потому что пакет из `make package` не подписан. Пакет, поставленный из файла, закрепляется за этим файлом; как вернуться на репозиторий — в README, раздел «Обновление и удаление».
