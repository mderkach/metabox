import importlib.util
import json
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "pre-push.py"
SPEC = importlib.util.spec_from_file_location("pre_push", SCRIPT)
assert SPEC and SPEC.loader
pre_push = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pre_push)


class SelectChecksTests(unittest.TestCase):
    def test_empty_or_forced_runs_full_suite(self):
        scope, checks = pre_push.select_checks([])
        self.assertEqual(scope, "full")
        self.assertIn("tests-full", checks)
        scope2, checks2 = pre_push.select_checks(["README.md"], force_full=True)
        self.assertEqual(scope2, "full")
        self.assertIn("tests-full", checks2)

    def test_docs_only_runs_fast_doc_checks(self):
        scope, checks = pre_push.select_checks(
            ["docs/Maintaining.md", "openspec/specs/apply/spec.md", "openspec/changes/demo/.openspec.yaml"]
        )
        self.assertEqual(scope, "docs")
        self.assertEqual(checks, {"format", "trace", "docs", "harness", "specs"})

    def test_version_only_checks_json_diff(self):
        base_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.14", "scripts": {"build": "vite"}})
        head_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.15", "scripts": {"build": "vite"}})
        files = {("base", "apps/web/package.json"): base_pkg, ("head", "apps/web/package.json"): head_pkg}
        scope, checks = pre_push.select_checks(
            ["VERSION", "apps/web/package.json"],
            read_file=lambda s, p: files.get((s, p)),
        )
        self.assertEqual(scope, "version")
        self.assertEqual(checks, {"format", "trace", "docs"})

        dep_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.15", "scripts": {"build": "tsc"}})
        files[("head", "apps/web/package.json")] = dep_pkg
        scope2, checks2 = pre_push.select_checks(
            ["VERSION", "apps/web/package.json"],
            read_file=lambda s, p: files.get((s, p)),
        )
        self.assertEqual(scope2, "full")
        self.assertIn("tests-full", checks2)

    def test_fe_only_skips_go_and_runs_web_checks(self):
        scope, checks = pre_push.select_checks(["apps/web/src/pages/Overview/ui/OverviewPage.tsx"])
        self.assertEqual(scope, "fe")
        self.assertIn("tests-web", checks)
        self.assertIn("types", checks)
        self.assertNotIn("lint-go", checks)
        self.assertNotIn("tests-daemon", checks)

    def test_daemon_only_includes_cross_layer_contract_tests(self):
        scope, checks = pre_push.select_checks(["apps/metaboxd/internal/httpapi/httpapi.go"])
        self.assertEqual(scope, "daemon")
        self.assertIn("lint-go-daemon", checks)
        self.assertIn("tests-daemon", checks)
        self.assertIn("tests-daemon-contracts", checks)
        self.assertNotIn("tests-web", checks)
        self.assertNotIn("types", checks)

    def test_shared_infra_or_manifest_change_fails_closed_to_full(self):
        for path in ("Makefile", "package.json", "apps/metaboxd/go.mod", "tools/schemagen/main.go", ".github/workflows/ci.yml"):
            scope, checks = pre_push.select_checks([path])
            self.assertEqual(scope, "full", msg=path)
            self.assertIn("tests-full", checks)


if __name__ == "__main__":
    unittest.main()
