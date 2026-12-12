import hashlib
import importlib.util
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[2] / ".github/scripts/docs-check.py"


def req_id(prefix, number):
    return f"{prefix}-{number}"


def sha256_lf(text):
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def sample_en_spec():
    first = req_id("AC", 115)
    second = req_id("NFR", 9)
    return (
        "# simple-routes Specification\n\n"
        "## Requirements\n\n"
        f"### Requirement: {first} Shared draft\n\n"
        "Routes SHALL share a draft.\n\n"
        f"### Requirement: {second} Fast startup\n\n"
        "Startup SHALL stay fast.\n"
    )


def sample_ru_spec(source, digest, *, include_notice=True, include_second_id=True):
    first = req_id("AC", 115)
    second = req_id("NFR", 9)
    notice = (
        f"Эта страница — производный перевод `{source}`. "
        "При расхождении текстов приоритет имеет английская спецификация.\n\n"
        if include_notice
        else ""
    )
    second_section = f"### Требование: {second} Быстрый запуск\n" if include_second_id else ""
    return (
        "---\n"
        f"source: {source}\n"
        f"source_sha256: {digest}\n"
        "---\n\n"
        "# Спецификация simple-routes\n\n"
        f"{notice}"
        f"### Требование: {first} Общий черновик\n\n"
        f"{second_section}"
    )


class DocsCheckTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.source = "openspec/specs/simple-routes/spec.md"
        self.en_text = sample_en_spec()
        self.digest = sha256_lf(self.en_text)
        self.write(self.source, self.en_text)
        self.write(
            "apps/docs/ru/specs/simple-routes.md",
            sample_ru_spec(self.source, self.digest),
        )

    def write(self, rel_path, content):
        path = self.root / rel_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def run_check(self, *args):
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), "--root", str(self.root), *args],
            capture_output=True,
            text=True,
        )

    def test_fresh_translation_passes(self):
        result = self.run_check()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_modified_english_source_fails_until_refreshed(self):
        updated_en = self.en_text + "\n#### Scenario: Extra\n"
        self.write(self.source, updated_en)
        stale = self.run_check()
        self.assertEqual(stale.returncode, 1)
        self.assertIn("translation is stale", stale.stdout)
        self.assertIn("--hash", stale.stdout)

        new_digest = sha256_lf(updated_en)
        self.write(
            "apps/docs/ru/specs/simple-routes.md",
            sample_ru_spec(self.source, new_digest),
        )
        refreshed = self.run_check()
        self.assertEqual(refreshed.returncode, 0, refreshed.stdout + refreshed.stderr)

    def test_missing_requirement_id_fails(self):
        self.write(
            "apps/docs/ru/specs/simple-routes.md",
            sample_ru_spec(self.source, self.digest, include_second_id=False),
        )
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("missing requirement identifier", result.stdout)
        self.assertIn(req_id("NFR", 9), result.stdout)

    def test_missing_prevailing_language_notice_fails(self):
        self.write(
            "apps/docs/ru/specs/simple-routes.md",
            sample_ru_spec(self.source, self.digest, include_notice=False),
        )
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("prevailing-language notice", result.stdout)

    def test_missing_required_simple_routes_translation_fails(self):
        (self.root / "apps/docs/ru/specs/simple-routes.md").unlink()
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("required Russian specification translation", result.stdout)

    def test_new_english_domain_without_translation_fails(self):
        self.write(
            "openspec/specs/brand-new-domain/spec.md",
            f"# brand-new-domain\n\n### Requirement: {req_id('AC', 200)} New\n",
        )
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("brand-new-domain", result.stdout)

    def test_translated_allowlisted_domain_fails_until_removed_from_allowlist(self):
        spec = importlib.util.spec_from_file_location("docs_check", SCRIPT)
        self.assertIsNotNone(spec)
        self.assertIsNotNone(spec.loader)
        docs_check = importlib.util.module_from_spec(spec)
        previous_dont_write_bytecode = sys.dont_write_bytecode
        sys.dont_write_bytecode = True
        try:
            spec.loader.exec_module(docs_check)
        finally:
            sys.dont_write_bytecode = previous_dont_write_bytecode
        if not docs_check.UNTRANSLATED_ALLOWLIST:
            self.skipTest("UNTRANSLATED_ALLOWLIST is empty")
        domain = sorted(docs_check.UNTRANSLATED_ALLOWLIST)[0]
        domain_source = f"openspec/specs/{domain}/spec.md"
        domain_en = f"# {domain}\n\n### Requirement: {req_id('AC', 10)} Allowlisted\n"
        self.write(domain_source, domain_en)
        self.write(
            f"apps/docs/ru/specs/{domain}.md",
            (
                "---\n"
                f"source: {domain_source}\n"
                f"source_sha256: {sha256_lf(domain_en)}\n"
                "---\n\n"
                f"Перевод `{domain_source}`. Приоритет имеет английская спецификация.\n\n"
                f"### Требование: {req_id('AC', 10)} В списке исключений\n"
            ),
        )
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("UNTRANSLATED_ALLOWLIST", result.stdout)

    def test_reserved_pages_paths_fail(self):
        self.write("apps/docs/public/install.sh", "#!/bin/sh\n")
        self.write("apps/docs/apk/index.md", "# conflict\n")
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("reserved GitHub Pages path 'install.sh'", result.stdout)
        self.assertIn("reserved GitHub Pages path 'apk'", result.stdout)

    def test_hash_helper_normalizes_crlf_to_lf(self):
        crlf_path = self.root / "openspec/specs/simple-routes/spec.md"
        crlf_path.write_bytes(self.en_text.replace("\n", "\r\n").encode("utf-8"))
        result = self.run_check("--hash", self.source)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), self.digest)


if __name__ == "__main__":
    unittest.main()
