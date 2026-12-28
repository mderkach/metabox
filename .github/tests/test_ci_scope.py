import importlib.util
import json
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ci-scope.py"
SPEC = importlib.util.spec_from_file_location("ci_scope", SCRIPT)
assert SPEC and SPEC.loader
ci_scope = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ci_scope)


class ClassifyPathsTests(unittest.TestCase):
    def test_empty_paths_falls_back_to_full(self):
        self.assertEqual(ci_scope.classify_paths([]), "full")

    def test_markdown_docs_and_specs_are_docs_only(self):
        paths = [
            "README.md",
            "README.ru.md",
            "docs/Maintaining.md",
            "docs/adr/decision-example.md",
            "openspec/specs/apply/spec.md",
            "openspec/changes/my-change/.openspec.yaml",
            "openspec/changes/archive/2026-12-26-old/.openspec.yaml",
            "apps/docs/ru/specs/apply.md",
            "apps/web/docs/guides/Performance.md",
            "apps/metaboxd/docs/guides/Testing.md",
        ]
        self.assertEqual(ci_scope.classify_paths(paths), "docs-only")

    def test_vitepress_code_or_openspec_config_forces_full(self):
        self.assertEqual(ci_scope.classify_paths(["apps/docs/.vitepress/config.ts"]), "full")
        self.assertEqual(ci_scope.classify_paths(["apps/docs/specs/[domain].paths.ts"]), "full")
        self.assertEqual(ci_scope.classify_paths(["apps/docs/package.json"]), "full")
        self.assertEqual(ci_scope.classify_paths(["openspec/config.yaml"]), "full")
        self.assertEqual(ci_scope.classify_paths(["docs/Maintaining.md", "apps/metaboxd/main.go"]), "full")

    def test_version_only_accepts_version_and_package_version_field(self):
        base_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.14", "scripts": {"build": "vite build"}})
        head_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.15", "scripts": {"build": "vite build"}})
        files = {
            ("head", "VERSION"): "0.1.0-rc.15\n",
            ("base", "apps/web/package.json"): base_pkg,
            ("head", "apps/web/package.json"): head_pkg,
        }
        scope = ci_scope.classify_paths(
            ["VERSION", "apps/web/package.json"],
            read_file=lambda side, rel: files.get((side, rel)),
        )
        self.assertEqual(scope, "version-only")

    def test_package_json_dependency_change_is_not_version_only(self):
        base_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.14", "dependencies": {"react": "19.3.1"}})
        head_pkg = json.dumps({"name": "web", "version": "0.1.0-rc.15", "dependencies": {"react": "19.3.2"}})
        files = {
            ("head", "VERSION"): "0.1.0-rc.15\n",
            ("base", "apps/web/package.json"): base_pkg,
            ("head", "apps/web/package.json"): head_pkg,
        }
        scope = ci_scope.classify_paths(
            ["VERSION", "apps/web/package.json"],
            read_file=lambda side, rel: files.get((side, rel)),
        )
        self.assertEqual(scope, "full")

    def test_version_only_fails_closed_when_reader_missing_or_invalid_version(self):
        self.assertEqual(ci_scope.classify_paths(["VERSION"]), "full")
        self.assertEqual(
            ci_scope.classify_paths(["VERSION"], read_file=lambda _s, _r: "0.1.0\nextra line\n"),
            "full",
        )


class VerifyChecksTests(unittest.TestCase):
    def _needs(self, overrides=None):
        all_jobs = set(ci_scope.REQUIRED_JOBS["full"]) | {"changes", "docs-fast"}
        needs = {job: {"result": "skipped"} for job in all_jobs}
        needs["changes"] = {"result": "success"}
        for job, result in (overrides or {}).items():
            needs[job] = {"result": result}
        return needs

    def test_docs_only_passes_when_docs_fast_succeeds(self):
        needs = self._needs({"docs-fast": "success"})
        self.assertEqual(ci_scope.verify_checks("docs-only", needs), [])

    def test_docs_only_fails_if_docs_fast_skipped(self):
        needs = self._needs()
        errors = ci_scope.verify_checks("docs-only", needs)
        self.assertTrue(any("docs-fast" in e for e in errors))

    def test_version_only_requires_go_web_package(self):
        needs = self._needs({"go": "success", "web": "success", "package": "success"})
        self.assertEqual(ci_scope.verify_checks("version-only", needs), [])
        needs["package"] = {"result": "skipped"}
        errors = ci_scope.verify_checks("version-only", needs)
        self.assertTrue(any("package" in e for e in errors))

    def test_full_requires_every_job_and_rejects_skipped_or_failed(self):
        full_ok = {job: "success" for job in ci_scope.REQUIRED_JOBS["full"]}
        self.assertEqual(ci_scope.verify_checks("full", self._needs(full_ok)), [])
        full_missing = dict(full_ok, **{"integration-update": "skipped"})
        errors = ci_scope.verify_checks("full", self._needs(full_missing))
        self.assertTrue(any("integration-update" in e for e in errors))

    def test_failed_changes_job_always_fails_checks(self):
        needs = self._needs({"changes": "failure", "docs-fast": "success"})
        errors = ci_scope.verify_checks("docs-only", needs)
        self.assertTrue(any("changes" in e for e in errors))

    def test_unknown_scope_fails_checks(self):
        needs = self._needs({"docs-fast": "success"})
        errors = ci_scope.verify_checks("", needs)
        self.assertTrue(any("unknown CI scope" in e for e in errors))

    def test_web_failure_fails_checks_for_full_and_version_only(self):
        full_ok = {job: "success" for job in ci_scope.REQUIRED_JOBS["full"]}
        full_web_failed = dict(full_ok, web="failure")
        full_errors = ci_scope.verify_checks("full", self._needs(full_web_failed))
        self.assertTrue(any("'web'" in e for e in full_errors))

        version_web_failed = {"go": "success", "web": "failure", "package": "success"}
        version_errors = ci_scope.verify_checks("version-only", self._needs(version_web_failed))
        self.assertTrue(any("'web'" in e for e in version_errors))


if __name__ == "__main__":
    unittest.main()
