#!/bin/sh
# Scenario check of both update rollback paths on the running OpenWrt test bench
# (`make update-rollback-check`):
#   1. A sing-box-extended package that fails post-install healthcheck is rolled back
#      by metaboxd (POST /api/updates/core) to the previous binary and /lib/apk/db/installed
#      version with metabox-singbox running and /etc/init.d/sing-box disabled.
#   2. A signed metaboxd package that fails /healthz is rolled back by the detached
#      procd helper (/lib/metabox/self-update) via apk to the staged signed previous.apk,
#      with /lib/apk/db/installed matching the restored version and <state-dir>/update.json
#      recording rolled_back.
set -eu

TARGET="${METABOX_TARGET_CONTAINER:-metabox-target-1}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLASH_API="http://127.0.0.1:9090"
CORE_BROKEN_VER="99.0.0-r0"
PANEL_PREV_VER="90.0.0-r0"
PANEL_BROKEN_VER="99.0.0-r0"
PANEL_BROKEN_SEMVER="99.0.0"
BENCH_KEY_NAME="metabox-bench-test.pem"
FEED_PORT="18080"
FEED_CONTAINER=""

docker inspect "$TARGET" >/dev/null 2>&1 || {
	echo "test bench is not up: run make up first" >&2
	exit 1
}

section() {
	echo "$(date +%H:%M:%S) $*"
}

fail() {
	echo "FAILED: $*" >&2
	exit 1
}

in_target() {
	docker exec "$TARGET" sh -eu -c "$1"
}

apk_installed_version() {
	pkg="$1"
	in_target "awk -v pkg='$pkg' '
		/^\$/ { if (m && v != \"\") { found = v; m = 0; exit } m = 0; v = \"\"; next }
		\$0 == \"P:\" pkg { m = 1; v = \"\"; next }
		m && /^V:/ { v = substr(\$0, 3); next }
		END { if (found != \"\") print found; else if (m && v != \"\") print v }
	' /lib/apk/db/installed"
}

wait_clash() {
	in_target "i=0
		while [ \$i -lt 30 ]; do
			if wget -qO- '$CLASH_API/version' >/dev/null 2>&1; then
				exit 0
			fi
			i=\$((i + 1))
			sleep 1
		done
		exit 1"
}

wait_health_version() {
	url="$1"
	want="$2"
	timeout="${3:-30}"
	in_target "i=0
		while [ \$i -lt $timeout ]; do
			body=\$(wget -q -T 2 -O - '$url' 2>/dev/null || true)
			ver=\$(printf '%s' \"\$body\" | jsonfilter -e '@.version' 2>/dev/null || true)
			if [ \"\$ver\" = '$want' ]; then
				exit 0
			fi
			i=\$((i + 1))
			sleep 1
		done
		exit 1"
}

json_field() {
	expr="$1"
	docker exec -i "$TARGET" jsonfilter -e "$expr" 2>/dev/null || true
}

bench_http() {
	method="$1"
	url="$2"
	origin="${3:-}"
	if [ -n "$origin" ]; then
		docker exec "$FEED_CONTAINER" curl -sS -w '\n%{http_code}' -X "$method" -H "Origin: $origin" "$url"
	else
		docker exec "$FEED_CONTAINER" curl -sS -w '\n%{http_code}' -X "$method" "$url"
	fi
}

WORK="$(mktemp -d)"

cleanup() {
	rc=$?
	trap - EXIT
	if [ -n "$FEED_CONTAINER" ]; then
		docker rm -f "$FEED_CONTAINER" >/dev/null 2>&1 || true
	fi
	docker exec "$TARGET" sh -c "
		ubus call service delete '{\"name\":\"metabox-bench-daemon\"}' >/dev/null 2>&1 || true
		ubus call service delete '{\"name\":\"metabox-update\"}' >/dev/null 2>&1 || true
		if [ -f /tmp/metabox-core-update/backup/sing-box ] && [ -f /usr/bin/sing-box ]; then
			if ! /etc/init.d/metabox-singbox running sing-box >/dev/null 2>&1; then
				cp /tmp/metabox-core-update/backup/sing-box /usr/bin/.sing-box.cleanup.\$\$ &&
					chmod 0755 /usr/bin/.sing-box.cleanup.\$\$ &&
					mv -f /usr/bin/.sing-box.cleanup.\$\$ /usr/bin/sing-box
			fi
		fi
		if [ -x /etc/init.d/sing-box ]; then
			/etc/init.d/sing-box stop >/dev/null 2>&1 || true
			/etc/init.d/sing-box disable >/dev/null 2>&1 || true
		fi
		rm -f /etc/rc.d/S*sing-box
		if ! /etc/init.d/metabox-singbox running sing-box >/dev/null 2>&1; then
			/etc/init.d/metabox-singbox restart >/dev/null 2>&1 || true
		fi
		rm -f '/etc/apk/keys/$BENCH_KEY_NAME' /etc/metabox/update.json /etc/metabox/updates.json /etc/metabox/core-apply.json /tmp/metabox-bench-feed.list
		rm -rf /tmp/metabox-core-update /tmp/metabox-self-update
		if ! /etc/init.d/metaboxd running metaboxd >/dev/null 2>&1; then
			/etc/init.d/metaboxd start >/dev/null 2>&1 || true
		fi
	" >/dev/null 2>&1 || true
	rm -rf "$WORK"
	exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

section "1. Baseline state and synthetic rollback packages"
ARCH="$(in_target 'head -n 1 /etc/apk/arch')"
[ -n "$ARCH" ] || fail "cannot read /etc/apk/arch from $TARGET"

ORIG_CORE_PIN_VER="$(sed -n '1s/^[0-9a-f]*  sing-box-extended_\(.*\)_openwrt_.*/\1/p' "$REPO_ROOT/sing-box-extended.sha256")"
[ -n "$ORIG_CORE_PIN_VER" ] || fail "cannot read fork version from sing-box-extended.sha256"
FORK_DEP="$(printf '%s' "$ORIG_CORE_PIN_VER" | sed 's/-extended-/./')"

ORIG_CORE_VER="$(apk_installed_version sing-box-extended)"
[ -n "$ORIG_CORE_VER" ] || fail "sing-box-extended is not listed in /lib/apk/db/installed"
ORIG_CORE_DEPS="$(in_target "awk '
	/^\$/ { if (m) exit; next }
	\$0 == \"P:sing-box-extended\" { m = 1; next }
	m && /^D:/ { print substr(\$0, 3); exit }
' /lib/apk/db/installed")"
ORIG_CORE_SHA="$(in_target "sha256sum /usr/bin/sing-box | awk '{print \$1}'")"

HEALTH_URL="$(in_target '
	for candidate in http://192.168.210.2:8080/healthz http://127.0.0.1:8080/healthz; do
		if wget -q -T 2 -O - "$candidate" >/dev/null 2>&1; then
			printf "%s" "$candidate"
			exit 0
		fi
	done
	exit 1
')" || fail "metaboxd /healthz is not reachable inside $TARGET"

ORIG_HEALTH_VER="$(in_target "wget -q -T 2 -O - '$HEALTH_URL' | jsonfilter -e '@.version'")"
[ -n "$ORIG_HEALTH_VER" ] || fail "metaboxd /healthz did not report a version"

in_target '/etc/init.d/metabox-singbox running sing-box' || fail "metabox-singbox is not running before the check"
wait_clash || fail "Clash API does not answer before the check"

docker cp "$TARGET:/usr/bin/sing-box" "$WORK/orig-sing-box"
docker cp "$TARGET:/usr/bin/metaboxd" "$WORK/orig-metaboxd"
docker cp "$TARGET:/etc/init.d/sing-box" "$WORK/orig-sing-box-init" 2>/dev/null || true

docker run --rm -i \
	-v "$WORK:/work" \
	-v "$REPO_ROOT/apps/metaboxd/package:/src/package:ro" \
	-v "$REPO_ROOT/apps/metaboxd/package-scripts:/src/package-scripts:ro" \
	-v "$REPO_ROOT/sing-box-extended.sha256:/src/sing-box-extended.sha256:ro" \
	-e "ARCH=$ARCH" \
	-e "FORK_DEP=$FORK_DEP" \
	-e "ORIG_CORE_PIN_VER=$ORIG_CORE_PIN_VER" \
	-e "ORIG_CORE_VER=$ORIG_CORE_VER" \
	-e "ORIG_CORE_DEPS=$ORIG_CORE_DEPS" \
	-e "CORE_BROKEN_VER=$CORE_BROKEN_VER" \
	-e "PANEL_PREV_VER=$PANEL_PREV_VER" \
	-e "PANEL_BROKEN_VER=$PANEL_BROKEN_VER" \
	alpine:3.23 sh -eu <<'MKPKG_SCRIPT'
trap 'chmod -R a+rwX /work 2>/dev/null || true' EXIT
apk add --no-cache openssl curl >/dev/null
echo "   mkpkg versions: arch=$ARCH orig_core=$ORIG_CORE_VER broken_core=$CORE_BROKEN_VER fork_dep=$FORK_DEP panel_prev=$PANEL_PREV_VER panel_broken=$PANEL_BROKEN_VER"

mkdir -p /work/keys
openssl ecparam -name prime256v1 -genkey -noout -out /work/bench-sign.pem 2>/dev/null
openssl pkey -in /work/bench-sign.pem -pubout -out /work/keys/metabox-bench-test.pem 2>/dev/null

# Broken sing-box-extended package: exits 1 on start and re-enables /etc/init.d/sing-box.
mkdir -p /tmp/core-broken/usr/bin /tmp/core-broken/etc/init.d
cat > /tmp/core-broken/usr/bin/sing-box <<"EOF"
#!/bin/sh
echo "broken sing-box core candidate" >&2
exit 1
EOF
chmod 0755 /tmp/core-broken/usr/bin/sing-box
if [ -f /work/orig-sing-box-init ]; then
	install -m 0755 /work/orig-sing-box-init /tmp/core-broken/etc/init.d/sing-box
fi
cat > /tmp/core-post-upgrade <<"EOF"
#!/bin/sh
if [ -x /etc/init.d/sing-box ]; then
	/etc/init.d/sing-box enable 2>/dev/null || ln -sf ../init.d/sing-box /etc/rc.d/S99sing-box
fi
exit 0
EOF
chmod 0755 /tmp/core-post-upgrade
echo "   mkpkg core-broken ($CORE_BROKEN_VER) deps=${ORIG_CORE_DEPS:-none}"
set -- \
	--info name:sing-box-extended \
	--info "version:${CORE_BROKEN_VER}" \
	--info "arch:${ARCH}" \
	--info description:"broken sing-box core test package" \
	--script post-upgrade:/tmp/core-post-upgrade \
	--files /tmp/core-broken \
	--output /work/core-broken.apk
if [ -n "$ORIG_CORE_DEPS" ]; then
	for dep in $ORIG_CORE_DEPS; do
		set -- "$@" --info "depends:${dep}"
	done
fi
apk mkpkg "$@"

# Download the pinned sing-box-extended package so metaboxd's pin verification accepts it as backup/previous.apk.
ORIG_CORE_PIN_NAME="sing-box-extended_${ORIG_CORE_PIN_VER}_openwrt_${ARCH}.apk"
echo "   fetch pinned core-restore (${ORIG_CORE_PIN_NAME})"
curl -fsSL -o /work/core-restore.apk \
	"https://github.com/shtorm-7/sing-box-extended/releases/download/v${ORIG_CORE_PIN_VER}/${ORIG_CORE_PIN_NAME}"
(cd /work && grep "  ${ORIG_CORE_PIN_NAME}\$" /src/sing-box-extended.sha256 | sed "s|  ${ORIG_CORE_PIN_NAME}\$|  core-restore.apk|" | sha256sum -c -)

# Signed previous metaboxd package containing the real bench daemon binary.
mkdir -p /tmp/panel-prev/usr/bin
cp -R /src/package/. /tmp/panel-prev/
install -m 0755 /work/orig-metaboxd /tmp/panel-prev/usr/bin/metaboxd
chmod 0755 /tmp/panel-prev/etc/init.d/metaboxd /tmp/panel-prev/etc/init.d/metabox-singbox \
	/tmp/panel-prev/lib/metabox/core-start /tmp/panel-prev/lib/metabox/self-update
echo "   mkpkg panel-previous ($PANEL_PREV_VER)"
apk mkpkg --sign-key /work/bench-sign.pem \
	--info name:metaboxd \
	--info "version:${PANEL_PREV_VER}" \
	--info "arch:${ARCH}" \
	--info description:"metaboxd baseline signed package" \
	--info "depends:sing-box-extended>=${FORK_DEP}" \
	--script post-upgrade:/src/package-scripts/post-upgrade \
	--files /tmp/panel-prev \
	--output /work/panel-previous.apk

# Signed broken metaboxd package that crashes immediately and fails /healthz.
mkdir -p /tmp/panel-broken/usr/bin
cp -R /src/package/. /tmp/panel-broken/
cat > /tmp/panel-broken/usr/bin/metaboxd <<"EOF"
#!/bin/sh
echo "broken metaboxd candidate" >&2
exit 1
EOF
chmod 0755 /tmp/panel-broken/usr/bin/metaboxd \
	/tmp/panel-broken/etc/init.d/metaboxd /tmp/panel-broken/etc/init.d/metabox-singbox \
	/tmp/panel-broken/lib/metabox/core-start /tmp/panel-broken/lib/metabox/self-update
echo "   mkpkg panel-broken ($PANEL_BROKEN_VER)"
apk mkpkg --sign-key /work/bench-sign.pem \
	--info name:metaboxd \
	--info "version:${PANEL_BROKEN_VER}" \
	--info "arch:${ARCH}" \
	--info description:"metaboxd broken test package" \
	--info "depends:sing-box-extended>=${FORK_DEP}" \
	--script post-upgrade:/src/package-scripts/post-upgrade \
	--files /tmp/panel-broken \
	--output /work/panel-broken.apk

apk verify --keys-dir /work/keys /work/panel-previous.apk /work/panel-broken.apk

mkdir -p /work/feed/testing "/work/feed/core/v${CORE_BROKEN_VER}" "/work/feed/core/v${ORIG_CORE_PIN_VER}"
cp /work/panel-previous.apk "/work/feed/testing/metaboxd-${PANEL_PREV_VER}.apk"
apk mkndx --keys-dir /work/keys --sign-key /work/bench-sign.pem \
	--output /work/feed/testing/packages.adb \
	"/work/feed/testing/metaboxd-${PANEL_PREV_VER}.apk"
apk verify --keys-dir /work/keys /work/feed/testing/packages.adb

CORE_BROKEN_NAME="sing-box-extended_${CORE_BROKEN_VER}_openwrt_${ARCH}.apk"
cp /work/core-broken.apk "/work/feed/core/v${CORE_BROKEN_VER}/${CORE_BROKEN_NAME}"
BROKEN_APK_SHA="$(sha256sum "/work/feed/core/v${CORE_BROKEN_VER}/${CORE_BROKEN_NAME}" | awk '{print $1}')"
printf '%s  %s\n' "$BROKEN_APK_SHA" "$CORE_BROKEN_NAME" > /work/feed/testing/sing-box-extended.sha256

ORIG_CORE_PIN_NAME="sing-box-extended_${ORIG_CORE_PIN_VER}_openwrt_${ARCH}.apk"
cp /work/core-restore.apk "/work/feed/core/v${ORIG_CORE_PIN_VER}/${ORIG_CORE_PIN_NAME}"
if [ "$ORIG_CORE_VER" != "$ORIG_CORE_PIN_VER" ]; then
	mkdir -p "/work/feed/core/v${ORIG_CORE_VER}"
	cp /work/core-restore.apk "/work/feed/core/v${ORIG_CORE_VER}/sing-box-extended_${ORIG_CORE_VER}_openwrt_${ARCH}.apk"
fi
MKPKG_SCRIPT
echo "   arch=$ARCH, core=$ORIG_CORE_VER, metaboxd=/healthz version=$ORIG_HEALTH_VER"

section "2. Core package rollback via metaboxd on post-install healthcheck failure"
API_BASE="${HEALTH_URL%/healthz}"
API_LISTEN="${API_BASE#http://}"

if ! in_target '/usr/bin/metaboxd -h 2>&1 | grep -q -- "-core-release-base-url"'; then
	fail "metaboxd does not support -core-release-base-url yet; cannot point StageCoreCandidate at the local bench HTTP mirror"
fi

docker cp "$WORK/keys/$BENCH_KEY_NAME" "$TARGET:/etc/apk/keys/$BENCH_KEY_NAME"

FEED_CONTAINER="metabox-bench-feed-$$"
docker run -d \
	--name "$FEED_CONTAINER" \
	--network "container:$TARGET" \
	-v "$WORK/feed:/feed:ro" \
	alpine:3.23 sh -eu -c "apk add --no-cache busybox-extras curl >/dev/null && exec httpd -f -p 127.0.0.1:$FEED_PORT -h /feed" >/dev/null

i=0
while [ "$i" -lt 30 ]; do
	if [ "$(docker inspect -f '{{.State.Running}}' "$FEED_CONTAINER" 2>/dev/null || echo false)" != "true" ]; then
		docker logs "$FEED_CONTAINER" >&2 || true
		fail "local bench feed container exited early"
	fi
	if in_target "wget -q -T 2 -O /dev/null 'http://127.0.0.1:$FEED_PORT/testing/sing-box-extended.sha256' 2>/dev/null"; then
		break
	fi
	i=$((i + 1))
	sleep 1
done
if [ "$i" -ge 30 ]; then
	docker logs "$FEED_CONTAINER" >&2 || true
	fail "local bench feed server did not become ready on 127.0.0.1:$FEED_PORT"
fi

HEALTH_DNS_NAME="$(in_target 'uci -q get metabox.main.health_dns_name 2>/dev/null || true')"

in_target "
	printf 'http://127.0.0.1:%s/testing\n' '$FEED_PORT' > /tmp/metabox-bench-feed.list
	/etc/init.d/metaboxd stop >/dev/null 2>&1 || true
	i=0
	while [ \$i -lt 15 ]; do
		if ! /etc/init.d/metaboxd running metaboxd >/dev/null 2>&1; then
			break
		fi
		i=\$((i + 1))
		sleep 1
	done
	rm -f /etc/metabox/updates.json /etc/metabox/core-apply.json
	ubus call service set '{
		\"name\":\"metabox-bench-daemon\",
		\"instances\":{
			\"metaboxd\":{
				\"command\":[
					\"/usr/bin/metaboxd\",
					\"-listen\",\"$API_LISTEN\",
					\"-config-dir\",\"/etc/sing-box\",
					\"-config-name\",\"config.json\",
					\"-state-dir\",\"/etc/metabox\",
					\"-singbox\",\"/usr/bin/sing-box\",
					\"-apk\",\"/usr/bin/apk\",
					\"-apk-keys\",\"/etc/apk/keys\",
					\"-apk-feed\",\"/tmp/metabox-bench-feed.list\",
					\"-core-release-base-url\",\"http://127.0.0.1:$FEED_PORT/core\",
					\"-ubus\",\"/bin/ubus\",
					\"-clash-port\",\"9090\",
					\"-health-dns-name\",\"$HEALTH_DNS_NAME\",
					\"-cycle-timeout\",\"30s\",
					\"-log-level\",\"info\"
				],
				\"stdout\":true,
				\"stderr\":true
			}
		}
	}'
"
wait_health_version "$HEALTH_URL" "$ORIG_HEALTH_VER" 30 || fail "bench metaboxd with local core release mirror did not answer /healthz"

CHECK_RAW="$(bench_http POST "$API_BASE/api/updates/check" "$API_BASE")"
CHECK_STATUS="$(printf '%s\n' "$CHECK_RAW" | tail -n 1)"
CHECK_BODY="$(printf '%s\n' "$CHECK_RAW" | sed '$d')"
[ "$CHECK_STATUS" = "200" ] || fail "POST /api/updates/check returned HTTP $CHECK_STATUS: $CHECK_BODY"
CHECK_CORE_VER="$(printf '%s' "$CHECK_BODY" | json_field '@.core.latest')"
[ "$CHECK_CORE_VER" = "$CORE_BROKEN_VER" ] || fail "POST /api/updates/check reported core.latest='$CHECK_CORE_VER', expected '$CORE_BROKEN_VER' ($CHECK_BODY)"

START_RAW="$(bench_http POST "$API_BASE/api/updates/core" "$API_BASE")"
START_STATUS="$(printf '%s\n' "$START_RAW" | tail -n 1)"
START_BODY="$(printf '%s\n' "$START_RAW" | sed '$d')"
[ "$START_STATUS" = "202" ] || fail "POST /api/updates/core returned HTTP $START_STATUS: $START_BODY"
TX_ID="$(printf '%s' "$START_BODY" | json_field '@.id')"
[ -n "$TX_ID" ] || fail "POST /api/updates/core returned no transaction id: $START_BODY"

TX_PHASE=""
TX_BODY=""
i=0
while [ "$i" -lt 90 ]; do
	POLL_RAW="$(bench_http GET "$API_BASE/api/updates/core/$TX_ID")"
	POLL_STATUS="$(printf '%s\n' "$POLL_RAW" | tail -n 1)"
	TX_BODY="$(printf '%s\n' "$POLL_RAW" | sed '$d')"
	[ "$POLL_STATUS" = "200" ] || fail "GET /api/updates/core/$TX_ID returned HTTP $POLL_STATUS: $TX_BODY"
	TX_PHASE="$(printf '%s' "$TX_BODY" | json_field '@.phase')"
	if [ -n "$TX_PHASE" ] && [ "$TX_PHASE" != "applying" ]; then
		break
	fi
	i=$((i + 1))
	sleep 1
done

if [ "$TX_PHASE" != "rolled_back" ]; then
	echo "core transaction: ${TX_BODY:-missing}" >&2
	docker exec "$TARGET" logread | tail -n 50 >&2 || true
	fail "expected core transaction phase=rolled_back, got '${TX_PHASE:-missing}'"
fi
echo "   metaboxd core transaction $TX_ID reached phase=rolled_back"

wait_clash || fail "restored core did not answer Clash API after rollback"
in_target '/etc/init.d/metabox-singbox running sing-box' || fail "metabox-singbox is not running after core rollback"

RESTORED_CORE_SHA="$(in_target "sha256sum /usr/bin/sing-box | awk '{print \$1}'")"
[ "$RESTORED_CORE_SHA" = "$ORIG_CORE_SHA" ] || fail "restored /usr/bin/sing-box sha256 mismatch ($RESTORED_CORE_SHA != $ORIG_CORE_SHA)"

if in_target 'ls /etc/rc.d/S*sing-box >/dev/null 2>&1'; then
	fail "/etc/init.d/sing-box is still enabled after core rollback"
fi
if in_target '[ -x /etc/init.d/sing-box ] && /etc/init.d/sing-box enabled >/dev/null 2>&1'; then
	fail "/etc/init.d/sing-box reports enabled after core rollback"
fi

RESTORED_CORE_DB_VER="$(apk_installed_version sing-box-extended)"
if [ "$RESTORED_CORE_DB_VER" != "$ORIG_CORE_VER" ]; then
	docker exec "$TARGET" logread | tail -n 50 >&2 || true
	docker exec "$TARGET" sh -c 'cat /etc/apk/world; echo "---"; grep -A10 "^P:sing-box-extended$" /lib/apk/db/installed || true' >&2 || true
	fail "/lib/apk/db/installed sing-box-extended version is '$RESTORED_CORE_DB_VER', expected '$ORIG_CORE_VER' (core rollback restored /usr/bin/sing-box without restoring the apk database)"
fi

docker rm -f "$FEED_CONTAINER" >/dev/null 2>&1 || true
FEED_CONTAINER=""
in_target '
	ubus call service delete "{\"name\":\"metabox-bench-daemon\"}" >/dev/null 2>&1 || true
	i=0
	while [ $i -lt 15 ]; do
		if ! ubus call service list "{\"name\":\"metabox-bench-daemon\"}" 2>/dev/null | jsonfilter -e "@[\"metabox-bench-daemon\"].instances.metaboxd.running" 2>/dev/null | grep -qx true; then
			break
		fi
		i=$((i + 1))
		sleep 1
	done
	rm -f /tmp/metabox-bench-feed.list /etc/metabox/updates.json /etc/metabox/core-apply.json
	/etc/init.d/metaboxd start
'
wait_health_version "$HEALTH_URL" "$ORIG_HEALTH_VER" 30 || fail "service metaboxd did not answer /healthz after core rollback scenario"

echo "Core package rollback through metaboxd restored the previous sing-box binary, /lib/apk/db/installed and kept /etc/init.d/sing-box disabled."

section "3. Panel self-update rollback via detached procd helper"
in_target '
	rm -rf /tmp/metabox-self-update
	mkdir -p /tmp/metabox-self-update
	chmod 0700 /tmp/metabox-self-update
'
docker cp "$WORK/panel-previous.apk" "$TARGET:/tmp/metabox-self-update/previous.apk"
docker cp "$WORK/panel-broken.apk" "$TARGET:/tmp/metabox-self-update/candidate.apk"

in_target '
	apk verify --keys-dir /etc/apk/keys /tmp/metabox-self-update/previous.apk /tmp/metabox-self-update/candidate.apk
	apk add --no-network /tmp/metabox-self-update/previous.apk
	grep -q "option listen_port '\''8080'\''" /etc/config/metabox
'
BASE_PANEL_DB_VER="$(apk_installed_version metaboxd)"
[ "$BASE_PANEL_DB_VER" = "$PANEL_PREV_VER" ] || fail "baseline metaboxd apk db version is $BASE_PANEL_DB_VER, expected $PANEL_PREV_VER"
wait_health_version "$HEALTH_URL" "$ORIG_HEALTH_VER" 30 || fail "baseline metaboxd did not answer /healthz with $ORIG_HEALTH_VER"

SINGBOX_PID_BEFORE="$(in_target 'ubus call service list "{\"name\":\"metabox-singbox\"}" | jsonfilter -e "@[\"metabox-singbox\"].instances[\"sing-box\"].pid" | head -n 1')"
[ -n "$SINGBOX_PID_BEFORE" ] || fail "cannot read metabox-singbox pid before panel self-update"

in_target "
	rm -f /etc/metabox/update.json
	ubus call service set '{
		\"name\":\"metabox-update\",
		\"instances\":{
			\"update\":{
				\"command\":[
					\"/lib/metabox/self-update\",
					\"--state-file\",\"/etc/metabox/update.json\",
					\"--candidate\",\"/tmp/metabox-self-update/candidate.apk\",
					\"--previous\",\"/tmp/metabox-self-update/previous.apk\",
					\"--target-version\",\"$PANEL_BROKEN_SEMVER\",
					\"--previous-version\",\"$ORIG_HEALTH_VER\",
					\"--health-url\",\"$HEALTH_URL\",
					\"--apk\",\"/usr/bin/apk\",
					\"--init-script\",\"/etc/init.d/metaboxd\",
					\"--ubus\",\"/bin/ubus\",
					\"--timeout\",\"6\"
				],
				\"stdout\":true,
				\"stderr\":true
			}
		}
	}'
"

PHASE=""
i=0
while [ "$i" -lt 45 ]; do
	if in_target '[ -s /etc/metabox/update.json ]'; then
		PHASE="$(in_target 'jsonfilter -i /etc/metabox/update.json -e "@.phase" 2>/dev/null || true')"
		if [ -n "$PHASE" ] && [ "$PHASE" != "applying" ]; then
			break
		fi
	fi
	i=$((i + 1))
	sleep 1
done

STATE_JSON="$(in_target 'cat /etc/metabox/update.json 2>/dev/null || true')"
if [ "$PHASE" != "rolled_back" ]; then
	echo "update.json: ${STATE_JSON:-missing}" >&2
	docker exec "$TARGET" logread | tail -n 50 >&2 || true
	fail "expected update.json phase=rolled_back, got '${PHASE:-missing}'"
fi

STATE_TARGET="$(in_target 'jsonfilter -i /etc/metabox/update.json -e "@.target_version" 2>/dev/null || true')"
STATE_PREV="$(in_target 'jsonfilter -i /etc/metabox/update.json -e "@.previous_version" 2>/dev/null || true')"
STATE_REASON="$(in_target 'jsonfilter -i /etc/metabox/update.json -e "@.reason" 2>/dev/null || true')"
[ "$STATE_TARGET" = "$PANEL_BROKEN_SEMVER" ] || fail "update.json target_version is '$STATE_TARGET', expected '$PANEL_BROKEN_SEMVER'"
[ "$STATE_PREV" = "$ORIG_HEALTH_VER" ] || fail "update.json previous_version is '$STATE_PREV', expected '$ORIG_HEALTH_VER'"
[ -n "$STATE_REASON" ] || fail "update.json reason is empty"

RESTORED_PANEL_DB_VER="$(apk_installed_version metaboxd)"
[ "$RESTORED_PANEL_DB_VER" = "$PANEL_PREV_VER" ] || fail "/lib/apk/db/installed metaboxd version is '$RESTORED_PANEL_DB_VER', expected '$PANEL_PREV_VER'"

wait_health_version "$HEALTH_URL" "$ORIG_HEALTH_VER" 30 || fail "restored metaboxd did not answer /healthz with $ORIG_HEALTH_VER"

if in_target 'ubus call service list "{\"name\":\"metabox-update\"}" | jsonfilter -e "@[\"metabox-update\"].instances.update.running" 2>/dev/null | grep -qx true'; then
	fail "transient procd service metabox-update is still running after rollback"
fi

SINGBOX_PID_AFTER="$(in_target 'ubus call service list "{\"name\":\"metabox-singbox\"}" | jsonfilter -e "@[\"metabox-singbox\"].instances[\"sing-box\"].pid" | head -n 1')"
[ "$SINGBOX_PID_AFTER" = "$SINGBOX_PID_BEFORE" ] || fail "metabox-singbox restarted during panel self-update ($SINGBOX_PID_BEFORE -> $SINGBOX_PID_AFTER)"
wait_clash || fail "Clash API stopped answering after panel self-update rollback"

echo "Panel self-update rollback restored previous.apk via procd helper with matching /lib/apk/db/installed and update.json."
echo
echo "Both update rollback paths passed on the OpenWrt test bench."
