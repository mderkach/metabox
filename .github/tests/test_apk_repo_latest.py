import importlib.util
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / ".github/scripts/apk-repo-latest.py"


def load_module():
    spec = importlib.util.spec_from_file_location("apk_repo_latest", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


MOD = load_module()


class ApkRepoLatestTest(unittest.TestCase):
    def test_picks_highest_semver_regardless_of_publish_order(self):
        tags = ["v0.1.5", "v0.2.0", "v0.1.4"]
        self.assertEqual(MOD.select_latest_tag(tags, "stable"), "v0.2.0")
        self.assertEqual(MOD.select_latest_tag(tags, "testing"), "v0.2.0")

    def test_stable_excludes_prereleases_testing_includes_them(self):
        tags = ["v0.2.0-rc.2", "v0.1.9", "v0.2.0-rc.10"]
        self.assertEqual(MOD.select_latest_tag(tags, "stable"), "v0.1.9")
        self.assertEqual(MOD.select_latest_tag(tags, "testing"), "v0.2.0-rc.10")

    def test_release_outranks_its_prerelease(self):
        tags = ["v0.2.0-rc.10", "v0.2.0", "v0.2.0-beta.1"]
        self.assertEqual(MOD.select_latest_tag(tags, "testing"), "v0.2.0")
        self.assertEqual(MOD.select_latest_tag(tags, "stable"), "v0.2.0")

    def test_prerelease_numeric_and_lexical_precedence(self):
        tags = ["v1.0.0-alpha", "v1.0.0-alpha.1", "v1.0.0-1", "v1.0.0-beta"]
        self.assertEqual(MOD.select_latest_tag(tags, "testing"), "v1.0.0-beta")

    def test_ignores_invalid_tags_and_empty_input(self):
        tags = ["nightly", "v0.1.0+build1", "v01.0.0", "v0.1.0-01", ""]
        self.assertIsNone(MOD.select_latest_tag(tags, "testing"))
        self.assertIsNone(MOD.select_latest_tag([], "stable"))

    def test_cli_reads_stdin(self):
        res = subprocess.run(
            [sys.executable, "-I", str(SCRIPT), "testing"],
            input="v0.1.5\nv0.2.0-rc.10\nv0.2.0-rc.2\n",
            text=True,
            capture_output=True,
            check=True,
        )
        self.assertEqual(res.stdout, "v0.2.0-rc.10\n")


if __name__ == "__main__":
    unittest.main()
