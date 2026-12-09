#!/usr/bin/env python3
"""Verifies derived Russian OpenSpec pages and GitHub Pages path boundaries.

Checks that every derived Russian specification under apps/docs/ru/specs/ names its canonical
English source, matches the LF-normalized SHA-256 of that source, carries the prevailing-English
notice, and preserves every requirement identifier from the English specification.
"""
import argparse
import hashlib
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[2]
ENGLISH_SPECS_DIR = "openspec/specs"
DOCS_DIR = "apps/docs"
RU_SPECS_DIR = "apps/docs/ru/specs"
RESERVED_PAGES_PATHS = ("apk", "install.sh")

HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")
REQ_HEADING = re.compile(r"^### Requirement:\s+((?:AC|NFR|UX)-\d+)\b", re.M)
PREVAILING_NOTICE = re.compile(
    r"(?:приоритет[^\n.!?]*английск|английск[^\n.!?]*(?:приоритет|преоблада|имеет\s+силу))",
    re.I,
)

REQUIRED_TRANSLATED = frozenset({"simple-routes"})

# Pre-existing English specification domains not yet translated into Russian.
# Remove a domain here in the same commit that adds apps/docs/ru/specs/<domain>.md.
UNTRANSLATED_ALLOWLIST = frozenset(
    {
        "access",
        "apply",
        "clash-api",
        "config-editor",
        "connections",
        "dataplane",
        "dev-environment",
        "devices",
        "dns-route-alignment",
        "how-it-works",
        "json-editing",
        "localization",
        "logs",
        "mcp",
        "non-functional",
        "outbound-metadata",
        "overview",
        "panel",
        "proxies",
        "route-explanation",
        "routing-rules",
        "rule-sets",
        "service",
        "service-route-diagnostics",
        "settings",
        "setup",
    }
)


class Report:
    def __init__(self):
        self.errors = []

    def error(self, where, message, fix=None):
        self.errors.append(f"{where}: {message}" + (f"\n  fix: {fix}" if fix else ""))


def sha256_lf(path):
    """Returns the lowercase hex SHA-256 of UTF-8 text normalized to LF line endings."""
    text = path.read_text(encoding="utf-8")
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def parse_frontmatter(text):
    """Parses simple key: value YAML frontmatter at the top of a Markdown file.

    Returns (fields_dict, body_text) or (None, text) when frontmatter is absent or unclosed.
    """
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    if not lines or lines[0].strip() != "---":
        return None, normalized
    end_idx = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        return None, normalized

    fields = {}
    for line in lines[1:end_idx]:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        fields[key.strip()] = value.strip().strip("'\"")
    body = "\n".join(lines[end_idx + 1 :])
    return fields, body


def requirement_ids(spec_text):
    """Returns ordered unique requirement IDs defined by '### Requirement:' headings."""
    seen = set()
    ordered = []
    for match in REQ_HEADING.finditer(spec_text):
        req_id = match.group(1)
        if req_id not in seen:
            seen.add(req_id)
            ordered.append(req_id)
    return ordered


def check_reserved_paths(root, report):
    docs_root = root / DOCS_DIR
    if not docs_root.is_dir():
        return
    scan_dirs = [
        docs_root,
        docs_root / "public",
        docs_root / ".vitepress" / "dist",
    ]
    for directory in scan_dirs:
        if not directory.is_dir():
            continue
        for reserved in RESERVED_PAGES_PATHS:
            for candidate in (directory / reserved, directory / f"{reserved}.md"):
                if candidate.exists():
                    rel = candidate.relative_to(root).as_posix()
                    report.error(
                        rel,
                        f"collides with reserved GitHub Pages path '{reserved}'",
                        "remove or rename this path so /apk/ and /install.sh stay owned by release assets",
                    )


def check_translations(root, report):
    en_root = root / ENGLISH_SPECS_DIR
    ru_root = root / RU_SPECS_DIR

    en_domains = set()
    if en_root.is_dir():
        for entry in sorted(en_root.iterdir()):
            if entry.is_dir() and (entry / "spec.md").is_file():
                en_domains.add(entry.name)

    ru_files = {}
    if ru_root.is_dir():
        for entry in sorted(ru_root.iterdir()):
            if entry.is_file() and entry.suffix == ".md" and entry.name != "index.md":
                ru_files[entry.stem] = entry

    for required in sorted(REQUIRED_TRANSLATED):
        if required not in ru_files:
            report.error(
                f"{RU_SPECS_DIR}/{required}.md",
                f"required Russian specification translation for '{required}' is missing",
                f"translate {ENGLISH_SPECS_DIR}/{required}/spec.md into {RU_SPECS_DIR}/{required}.md",
            )

    for domain in sorted(en_domains):
        if domain not in ru_files and domain not in UNTRANSLATED_ALLOWLIST:
            report.error(
                f"{ENGLISH_SPECS_DIR}/{domain}/spec.md",
                f"specification domain '{domain}' has no Russian translation in {RU_SPECS_DIR}/{domain}.md",
                f"translate {ENGLISH_SPECS_DIR}/{domain}/spec.md into {RU_SPECS_DIR}/{domain}.md",
            )

    for domain in sorted(ru_files):
        if domain in UNTRANSLATED_ALLOWLIST:
            report.error(
                f"{RU_SPECS_DIR}/{domain}.md",
                f"domain '{domain}' is translated and must be removed from UNTRANSLATED_ALLOWLIST",
                f"remove '{domain}' from UNTRANSLATED_ALLOWLIST in .github/scripts/docs-check.py",
            )

    for domain, ru_path in sorted(ru_files.items()):
        rel_ru = ru_path.relative_to(root).as_posix()
        text = ru_path.read_text(encoding="utf-8")
        fields, body = parse_frontmatter(text)
        if fields is None:
            report.error(
                rel_ru,
                "missing or unclosed YAML frontmatter",
                f"add YAML frontmatter with source: {ENGLISH_SPECS_DIR}/{domain}/spec.md and source_sha256",
            )
            continue

        expected_source = f"{ENGLISH_SPECS_DIR}/{domain}/spec.md"
        source = fields.get("source", "")
        if source != expected_source:
            report.error(
                rel_ru,
                f"frontmatter source is {source!r}, expected {expected_source!r}",
                f"set 'source: {expected_source}' in YAML frontmatter",
            )
            continue

        en_path = root / source
        if not en_path.is_file():
            report.error(
                rel_ru,
                f"canonical English source {source} does not exist",
                "point source to an existing file under openspec/specs/<domain>/spec.md",
            )
            continue

        recorded_hash = fields.get("source_sha256", "")
        actual_hash = sha256_lf(en_path)
        if not HEX_SHA256.match(recorded_hash):
            report.error(
                rel_ru,
                f"frontmatter source_sha256 {recorded_hash!r} is not a 64-character lowercase hex digest",
                f"update the translation and set source_sha256 to {actual_hash}",
            )
        elif recorded_hash != actual_hash:
            report.error(
                rel_ru,
                f"translation is stale: source_sha256 is {recorded_hash}, but {source} is {actual_hash}",
                f"refresh {rel_ru} from {source} and update source_sha256 using: python3 -I .github/scripts/docs-check.py --hash {source}",
            )

        if source not in body or not PREVAILING_NOTICE.search(body):
            report.error(
                rel_ru,
                f"missing Russian prevailing-language notice naming {source}",
                f"add a visible notice naming {source} and stating that the English specification prevails",
            )

        en_text = en_path.read_text(encoding="utf-8")
        missing_ids = [
            req_id
            for req_id in requirement_ids(en_text)
            if not re.search(rf"\b{re.escape(req_id)}\b", body)
        ]
        if missing_ids:
            report.error(
                rel_ru,
                f"missing requirement identifier(s) from {source}: {', '.join(missing_ids)}",
                "translate all requirements from the canonical English specification and keep every identifier",
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument(
        "--hash",
        dest="hash_path",
        type=Path,
        help="print the LF-normalized SHA-256 hex digest of a file and exit",
    )
    args = parser.parse_args()

    if args.hash_path is not None:
        target = args.hash_path if args.hash_path.is_absolute() else args.root / args.hash_path
        if not target.is_file():
            print(f"::error::{args.hash_path}: file does not exist", file=sys.stderr)
            return 1
        print(sha256_lf(target))
        return 0

    report = Report()
    check_reserved_paths(args.root, report)
    check_translations(args.root, report)

    for error in report.errors:
        print(f"::error::{error}")
    if report.errors:
        return 1
    print("Documentation translations and reserved Pages paths are valid.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
