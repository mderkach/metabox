import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest


REPO = Path(__file__).resolve().parents[2]
SCRIPT = Path(".github/scripts/agent-harness.py")
SOURCE = Path(".mcp.json")
CODEX = Path(".codex/config.toml")
ANTIGRAVITY = Path(".agents/plugins/metabox/mcp_config.json")


class AgentHarnessTest(unittest.TestCase):
    def setUp(self):
        worktree = tempfile.TemporaryDirectory()
        self.addCleanup(worktree.cleanup)
        self.root = Path(worktree.name)
        for path in (SCRIPT, SOURCE, CODEX):
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(REPO / path, target)
        for path in (ANTIGRAVITY.parent, Path(".agents/skills"), Path(".claude/skills")):
            (self.root / path).mkdir(parents=True, exist_ok=True)

    def run_harness(self, *args):
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), *args],
            cwd=self.root,
            env={**os.environ, "CONTEXT7_API_KEY": "test-key-must-stay-out-of-generated-files"},
            capture_output=True,
            text=True,
        )

    def test_preserves_context7_auth_and_stdio_servers(self):
        result = self.run_harness()
        self.assertEqual(result.returncode, 0, result.stderr)
        source = json.loads((self.root / SOURCE).read_text())["mcpServers"]
        codex_text = (self.root / CODEX).read_text()
        codex = tomllib.loads(codex_text)["mcp_servers"]
        antigravity_text = (self.root / ANTIGRAVITY).read_text()
        antigravity = json.loads(antigravity_text)["mcpServers"]

        for name in ("playwright", "chrome-devtools"):
            self.assertEqual(codex[name], source[name])
            self.assertEqual(antigravity[name], source[name])
        self.assertEqual(codex["context7"]["bearer_token_env_var"], "CONTEXT7_API_KEY")
        self.assertEqual(antigravity["context7"]["headers"], {"Authorization": "Bearer ${CONTEXT7_API_KEY}"})
        self.assertEqual(antigravity["context7"]["variables"], [{"name": "CONTEXT7_API_KEY"}])
        self.assertNotIn("test-key-must-stay-out-of-generated-files", codex_text + antigravity_text)

    def test_check_detects_stale_output_without_writing(self):
        result = self.run_harness()
        self.assertEqual(result.returncode, 0, result.stderr)
        path = self.root / ANTIGRAVITY
        path.write_text("{}\n")

        result = self.run_harness("--check")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(str(ANTIGRAVITY), result.stderr)
        self.assertEqual(path.read_text(), "{}\n")


if __name__ == "__main__":
    unittest.main()
