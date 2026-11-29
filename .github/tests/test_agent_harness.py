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
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        (self.root / ".gitignore").write_text("*.local.*\n.env\n.env.*\n.omc/\n")

    def add_skill(self, name, content="# Skill\n", create_md=True, link=True):
        skill_dir = self.root / ".agents/skills" / name
        skill_dir.mkdir(parents=True, exist_ok=True)
        if create_md:
            (skill_dir / "SKILL.md").write_text(content, encoding="utf-8")
        if link:
            os.symlink(f"../../.agents/skills/{name}", self.root / ".claude/skills" / name)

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

    def test_missing_skill_md_and_broken_symlink_fail(self):
        self.add_skill("empty-skill", create_md=False, link=True)
        result = self.run_harness()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("empty-skill", result.stderr)

    def test_valid_router_links_unicode_anchors_and_fences_pass(self):
        (self.root / "docs").mkdir()
        (self.root / "docs/guide with space.md").write_text("# Заголовок\n\n## Работа над интерфейсом\n", encoding="utf-8")
        os.symlink("docs/guide with space.md", self.root / "GUIDE.md")
        (self.root / "src.txt").write_text("ok\n")
        (self.root / "AGENTS.md").write_text(
            "# Root\n\n"
            "[RU](./docs/guide%20with%20space.md#работа-над-интерфейсом)\n"
            "[Symlink](./GUIDE.md#работа-над-интерфейсом)\n"
            "[Src](./src.txt)\n"
            "[External](https://example.com/nope)\n"
            "```md\n"
            "[Ignored](./does-not-exist.md#nope)\n"
            "```\n",
            encoding="utf-8",
        )
        result = self.run_harness()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_broken_link_anchor_escape_and_secret_target_fail(self):
        outside = tempfile.NamedTemporaryFile(delete=False)
        outside.close()
        self.addCleanup(lambda: Path(outside.name).unlink(missing_ok=True))
        os.symlink(outside.name, self.root / "escape.md")
        (self.root / ".env").write_text("SECRET=1\n")
        (self.root / "doc.md").write_text("# Title\n")
        (self.root / "AGENTS.md").write_text(
            "[Missing](./missing.md)\n"
            "[BadAnchor](./doc.md#missing-section)\n"
            "[Escape](../outside.md)\n"
            "[SymlinkOut](./escape.md)\n"
            "[Secret](./.env)\n",
            encoding="utf-8",
        )
        result = self.run_harness()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("AGENTS.md:1", result.stderr)
        self.assertIn("AGENTS.md:2", result.stderr)
        self.assertIn("AGENTS.md:3", result.stderr)
        self.assertIn("AGENTS.md:4", result.stderr)
        self.assertIn("AGENTS.md:5", result.stderr)

    def test_size_budgets_warn_above_threshold_without_failing(self):
        # Exact thresholds: no warnings
        (self.root / "AGENTS.md").write_bytes(b"a" * (24 * 1024))
        self.add_skill("exact-skill", content="b" * (12 * 1024))
        self.add_skill("openspec-propose", content="c" * (16 * 1024))
        result = self.run_harness()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("warning:", result.stderr)
        self.assertIn("generated OpenSpec skills", result.stdout)

        # One byte over threshold (including untracked nested router before staging): warns, exits 0
        (self.root / "apps/web").mkdir(parents=True)
        (self.root / "apps/web/AGENTS.md").write_bytes(b"x")
        self.add_skill("large-skill", content="b" * (12 * 1024 + 1))
        result = self.run_harness()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("warning: apps/web/AGENTS.md", result.stderr)
        self.assertIn("warning: .agents/skills/large-skill/SKILL.md", result.stderr)
        self.assertNotIn("warning: .agents/skills/openspec-propose", result.stderr)


if __name__ == "__main__":
    unittest.main()
