BIN        := dist/metaboxd
DEVICE_BIN := dist/metaboxd-linux-arm64
# Version in semver, a single source for the binary and the package.
VERSION    ?= $(shell cat VERSION)
# Fork version of the panel schemas: the daemon reports it to MCP agents next to the binary version.
SCHEMA_VERSION := $(shell sed -n 's/^export const SCHEMA_FORK_VERSION = "\(.*\)"$$/\1/p' apps/web/src/shared/api/generated.ts)
LDFLAGS    := -s -w -X metabox/internal/version.Version=$(VERSION) -X metabox/internal/version.Schema=$(SCHEMA_VERSION)

# Pins the version down: the `go` directive in go.mod raises it but does not lower it.
export GOTOOLCHAIN := go$(shell cat .go-version)

.PHONY: all help schema schema-daemon rule-set-snapshot web embed embed-pin daemon daemon-device daemon-target ldflags dev dev-mock test test-schemagen cache-fixture singbox-pin-check trace-check docs-check docs-build harness harness-check vet lint lint-daemon hooks clean up up-dev down sh target-sh apply-check reach-check dataplane-check update-rollback-check package stand-base stand-reset prepare

all: daemon ## Build the panel and daemon for this machine (default)

help: ## List available Make targets
	@echo 'Usage: make <target>'
	@awk -F ':[^#]*## ' '/^[a-zA-Z0-9_-]+:.*## / { printf "  %-18s %s\n", $$1, $$2 }' Makefile

# Without with_wireguard the schema loses the warp type; go:linkname in the fork requires
# -checklinkname=0. with_purego is added on top of the fork's set: otherwise
# with_naive_outbound pulls in cronet, whose libcronet.a GNU ld on CI rejects
# ("skipping incompatible"). The schema with purego comes out byte for byte the same.
# `go list -m` prints an empty Dir until the module is in the cache, so it is downloaded first;
# an empty Dir would silently drop the fork tags.
SINGBOX_DIR = $(or $(shell cd tools/schemagen && go mod download github.com/sagernet/sing-box && go list -m -f '{{.Dir}}' github.com/sagernet/sing-box),$(error sing-box fork module not found))
SCHEMA_TAGS = $(shell cat '$(SINGBOX_DIR)/release/DEFAULT_BUILD_TAGS'),with_purego
SCHEMA_LDFLAGS = $(shell cat '$(SINGBOX_DIR)/release/LDFLAGS')

schema: ## Generate the sing-box config schema and field metadata
	mkdir -p apps/web/src/shared/api
	cd tools/schemagen && go run \
		-tags "$(SCHEMA_TAGS)" -ldflags "$(SCHEMA_LDFLAGS)" . \
		-out ../../apps/web/src/shared/api/generated.ts \
		-fields ../../apps/metaboxd/internal/mcp/fields.generated.go \
		-metadata ../../apps/web/src/shared/api/fieldMetadata.generated.ts

schema-daemon: ## Generate the TypeScript contract for the daemon API
	mkdir -p apps/web/src/shared/api
	cd apps/metaboxd && go run ./cmd/contractgen \
		-root . \
		-out ../../apps/web/src/shared/api/daemon.generated.ts

# Snapshot of the rule set catalog embedded in the binary: with it the daemon starts before it has
# checked with the providers itself. It calls the GitHub API, so it is not part of the build.
rule-set-snapshot: ## Refresh the embedded rule set catalog from GitHub
	cd apps/metaboxd && go run ./cmd/rulesetsnap -out internal/ruleset/snapshot.json

web: ## Build the frontend for production
	pnpm --filter web build

# go:embed does not see directories above its package, so the SPA and core pin are copied here.
EMBED_DIR     := apps/metaboxd/internal/webui/static
PIN_EMBED_DIR := apps/metaboxd/internal/version/pin

# Depends on web: in a parallel build embed would copy a half-written directory.
embed: web ## Build the frontend and copy it into the daemon source tree
	find $(EMBED_DIR) -mindepth 1 ! -name .gitkeep -delete
	cp -R apps/web/dist/. $(EMBED_DIR)/

embed-pin: ## Copy sing-box-extended.sha256 into the daemon source tree
	cp sing-box-extended.sha256 $(PIN_EMBED_DIR)/sing-box-extended.sha256

daemon: embed embed-pin ## Build the daemon with the embedded panel for this machine
	cd apps/metaboxd && go build -ldflags "$(LDFLAGS)" -o ../../$(BIN) .

# Without CGO_ENABLED=0 the binary links to the libc of the build machine and will not
# start on the router.
daemon-device: embed embed-pin ## Build the daemon with the embedded panel for an arm64 router
	cd apps/metaboxd && GOOS=linux GOARCH=arm64 CGO_ENABLED=0 \
		go build -ldflags "$(LDFLAGS)" -o ../../$(DEVICE_BIN) .

# CI builds the daemon for its own arch without the panel, and takes the version stamps from here.
ldflags: ## Print the Go linker flags for the daemon
	@echo '$(LDFLAGS)'

dev: ## Start Vite with HMR against a running daemon (default: 127.0.0.1:8080)
	pnpm --filter web dev

dev-mock: ## Start Vite with HMR and mock API data, no daemon required
	pnpm --filter web dev:mock

test: ## Run daemon, schema generator and frontend tests
	cd apps/metaboxd && go test ./...
	$(MAKE) test-schemagen
	pnpm --filter web test

test-schemagen: ## Run schema generator tests
	cd tools/schemagen && go test \
		-tags "$(SCHEMA_TAGS)" -ldflags "$(SCHEMA_LDFLAGS)" ./...

# The cache file the daemon tests edit is written by the pinned fork itself.
cache-fixture: ## Regenerate the sing-box cache fixture for daemon tests
	cd tools/schemagen && go test \
		-tags "$(SCHEMA_TAGS)" -ldflags "$(SCHEMA_LDFLAGS)" \
		-run TestCacheFileFixture -count=1 . -update-cache-fixture

# install.sh carries the fork version and the router package hash as literals, because it runs
# from a bare router; they must equal the pin the test bench reads.
singbox-pin-check: ## Check the installer against the pinned sing-box version and checksum
	@set -eu; \
	line=$$(grep '_openwrt_aarch64_cortex-a53\.apk$$' sing-box-extended.sha256); \
	sum=$${line%% *}; \
	version=$${line#*sing-box-extended_}; version=$${version%%_openwrt_*}; \
	grep -qx "SINGBOX_VERSION=$$version" install.sh || { echo "install.sh SINGBOX_VERSION differs from sing-box-extended.sha256 ($$version)" >&2; exit 1; }; \
	grep -qx "SINGBOX_SHA256=$$sum" install.sh || { echo "install.sh SINGBOX_SHA256 differs from sing-box-extended.sha256 ($$sum)" >&2; exit 1; }

# Requirements point at their checks in docs/Verification.md, and code does not name documents.
# Coverage of the ticked criteria is reported, not enforced, until the table is filled.
trace-check: ## Check links between requirements, decisions and their verification
	python3 -I .github/scripts/trace-check.py --strict-coverage

docs-check: ## Check Russian OpenSpec translations and reserved Pages paths
	python3 -I .github/scripts/docs-check.py

docs-build: ## Build the VitePress documentation site
	pnpm --filter docs run docs:build

harness: ## Write the Codex and Antigravity MCP configs from .mcp.json
	python3 -I .github/scripts/agent-harness.py

harness-check: ## Check the agent MCP configs, skill links, routes and harness tests
	python3 -I .github/tests/test_agent_harness.py
	python3 -I .github/scripts/agent-harness.py --check

vet: ## Run go vet on the daemon and schema generator
	cd apps/metaboxd && go vet ./...
	cd tools/schemagen && go vet -tags "$(SCHEMA_TAGS)" ./...

GOLANGCI = go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.14.0

lint-daemon: ## Lint the Go daemon
	cd apps/metaboxd && $(GOLANGCI) run ./...

lint: lint-daemon ## Lint the Go daemon and schema generator
	cd tools/schemagen && $(GOLANGCI) run --build-tags "$(SCHEMA_TAGS)" ./...

hooks: ## Install Git hooks
	pnpm exec lefthook install

# Test bench settings are not committed and live in one file: docker compose reads it
# itself, make does through this directive. Otherwise `make package` would build the package for the arch
# of the default image, and the test bench next to it would start on the firmware image.
-include .devcontainer/.env

OPENWRT_PLATFORM ?= linux/aarch64_generic
METABOX_BASE_IMAGE ?= openwrt/rootfs:aarch64_generic-25.12.4
DAEMON_BINARY ?= $(DEVICE_BIN)
# The package version is derived from semver by apk rules: a pre-release is written
# as a suffix with an underscore and no dot, otherwise apk rejects the string or
# ranks the pre-release above the release. 0.1.0-rc.2 becomes 0.1.0_rc2, 0.1.0 is
# 0.1.0. apk cannot express other pre-releases and build metadata, and a version
# of that kind does not build into a package.
APK_VERSION := $(shell echo '$(VERSION)' | sed -nE \
	-e 's/^([0-9]+\.[0-9]+\.[0-9]+)$$/\1/p' \
	-e 's/^([0-9]+\.[0-9]+\.[0-9]+)-(alpha|beta|rc)\.([0-9]+)$$/\1_\2\3/p')
PKG_VERSION ?= $(APK_VERSION)-r0
# Empty: the arch of the base image and an unsigned package. The release sets both.
# A signed build passes --no-cache-filter package: the build cache does not see the secret
# and would return an unsigned package cached from an earlier build.
PKG_ARCH ?=
APK_SIGN_KEY ?=
comma := ,

# Values go to docker compose: it takes them from the environment, not from the Makefile.
export METABOX_BASE_IMAGE OPENWRT_PLATFORM DAEMON_BINARY PKG_VERSION

DC := docker compose -f .devcontainer/docker-compose.yml

# GOTOOLCHAIN goes into the container explicitly: the golang image keeps it at `local`, and
# the version from .go-version is not picked up there: the build fails as soon as
# go.mod requires a newer patch than the one frozen into the image.
daemon-target: embed-pin ## Build the daemon in the development container
	$(DC) up -d dev
	$(DC) exec -T -e GOTOOLCHAIN=$(GOTOOLCHAIN) dev sh -c 'cd apps/metaboxd && go build -ldflags "$(LDFLAGS)" -o ../../$(BIN) .'

# Panel package for the device. Built by the same stage that installs the panel into the
# test bench, and for the same arch that the test bench base declares: the delivery and
# the check cannot diverge. No OpenWrt SDK needed: apk-tools comes from alpine.
package: daemon-device ## Build the OpenWrt APK package
	$(if $(APK_VERSION),,$(error version $(VERSION) is not expressible as an apk version: need X.Y.Z or X.Y.Z-(alpha|beta|rc).N))
	docker build --platform $(OPENWRT_PLATFORM) \
		--build-arg BASE_IMAGE=$(METABOX_BASE_IMAGE) \
		--build-arg PKG_VERSION=$(PKG_VERSION) \
		--build-arg DAEMON_BINARY=$(DAEMON_BINARY) \
		--build-arg PKG_ARCH=$(PKG_ARCH) \
		$(if $(APK_SIGN_KEY),--secret id=apk_sign_key$(comma)src=$(APK_SIGN_KEY) --no-cache-filter package,) \
		--target package-out --output type=local,dest=dist \
		-f .devcontainer/target/Dockerfile .

# Target environment image from the device image on downloads.openwrt.org: the OpenWrt
# branch, arch and apk are the same as on the router. The target is manual: the device image
# changes less often than the test bench, and CI builds on the public rootfs of its arch.
DEVICE_IMAGE ?= metabox/openwrt-device:latest

stand-base: ## Build the OpenWrt test bench base image from device firmware
	docker build --platform $(OPENWRT_PLATFORM) \
		$(if $(DEVICE_IMAGE_URL),--build-arg DEVICE_IMAGE_URL=$(DEVICE_IMAGE_URL),) \
		-t $(DEVICE_IMAGE) .devcontainer/target/device-base

# The test bench installs the panel as a package, so it needs a binary for the device.
# --build is required: otherwise a sing-box version bump or a daemon change
# does not reach the test bench.
up: daemon-device ## Start the Docker test bench with the built panel on port 8080
	$(DC) up -d --build

# Same plus a dev server with HMR: the panel opens on 5173 and talks to the same daemon.
up-dev: daemon-device ## Start the Docker test bench and Vite with HMR on port 5173
	$(DC) --profile dev up -d --build

down: ## Stop the Docker test bench
	$(DC) --profile dev down

# The config lives in a named volume and survives down/up; reset restores
# the reference from the image.
stand-reset: down ## Delete the test bench config volume and restart with the reference config
	docker volume rm -f metabox_singbox-etc
	$(MAKE) up

sh: ## Open a shell in the development container
	$(DC) exec dev bash

target-sh: ## Open a shell in the OpenWrt test bench container
	$(DC) exec target sh

apply-check: ## Check the Apply cycle on the running test bench
	$(DC) exec -T target sh /usr/bin/apply-cycle-check

# The panel must be reachable from all local networks of the owner and from none of the
# external ones. Checked from outside: a client starts in each test bench network.
# Clash API listens on all addresses, and only the fw4 zones close it to guest and external
# clients: this checks the rules themselves, not just the address the panel listens on.
# Its reply from the wired network shows that a refusal elsewhere comes from the firewall.
reach-check: ## Check panel and Clash API access from the test bench networks
	@set -eu; \
	docker inspect metabox-target-1 >/dev/null 2>&1 || { echo "test bench is not up: run make up first" >&2; exit 1; }; \
	fail=0; \
	for net in lan guest wan; do \
		addr=$$(docker inspect metabox-target-1 \
			--format "{{ (index .NetworkSettings.Networks (printf \"metabox_%s\" \"$$net\")).IPAddress }}"); \
		for target in 8080/healthz 9090/version; do \
			case "$$net/$${target%%/*}" in lan/*|guest/8080) expect=reply ;; *) expect=refused ;; esac; \
			if docker run --rm --network "metabox_$$net" alpine:3 \
				wget -q -T 3 -O /dev/null "http://$$addr:$$target" >/dev/null 2>&1; \
			then got=reply; else got=refused; fi; \
			printf "%-6s %-16s %-13s expected %s, got %s\n" "$$net" "$$addr" "$${target%%/*}" "$$expect" "$$got"; \
			[ "$$got" = "$$expect" ] || fail=1; \
		done; \
	done; \
	if [ "$$fail" = 1 ]; then echo "FAILED: network reachability is not as required" >&2; exit 1; fi; \
	echo; echo "The panel is reachable from local networks and unreachable from the external one; the guest network does not reach the Clash API."

# Interception dataplane: wired-network clients routed through the test bench, nft
# counters, fail-closed when sing-box dies, Apply without restarting dnsmasq and fw4,
# stop leaves no traces. Needs a privileged test bench and a kernel with tproxy.
dataplane-check: ## Check traffic interception on the privileged test bench
	sh .devcontainer/dataplane-check.sh

# Core and panel update rollback paths on the running OpenWrt test bench: broken core
# package rolls back to the previous binary with /etc/init.d/sing-box disabled, and a
# signed broken metaboxd package is rolled back by /lib/metabox/self-update under procd.
update-rollback-check: ## Check core and panel update rollback paths on the test bench
	sh .devcontainer/update-rollback-check.sh

clean: ## Remove build outputs and embedded frontend files
	rm -rf dist apps/web/dist apps/docs/.vitepress/dist
	find $(EMBED_DIR) -mindepth 1 ! -name .gitkeep -delete
	find $(PIN_EMBED_DIR) -mindepth 1 ! -name .gitkeep -delete

# Called by pnpm's prepare script; skipped in CI so `pnpm install` does not
# touch git hooks or overwrite generated MCP configs before `harness-check`.
prepare: ## Install Git hooks and sync agent MCP configs locally
	@if [ -n "$$CI" ]; then exit 0; fi; \
	$(MAKE) hooks && $(MAKE) harness
