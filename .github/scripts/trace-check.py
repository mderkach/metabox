#!/usr/bin/env python3
"""Checks the links between requirements, their checks and the code.

Requirements point at the checks that confirm them through docs/Verification.md; code does not
point at documents. A failure names the file, the line and how to fix it.
"""
import argparse
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote


ROOT = Path(__file__).resolve().parents[2]
PRD = "docs/PRD.md"
INDEX = "docs/Verification.md"
ADRS = "docs/adr"
ADR_INDEX = "docs/adr/README.md"
# A requirement in the main specs is built; one in a change's delta is still in progress.
SPECS = "openspec/specs"
CHANGES = "openspec/changes"
# Rows under this heading are checked by hand by decision and name the reason; a manual row
# anywhere else is a check still owed.
ON_PURPOSE = "## Checked by hand on purpose"

ID = r"(?:AC|NFR|UX|SM)-\d+"
AC_LINE = re.compile(r"^- \[( |x)\] \*\*(AC-\d+)\.\*\*")
TABLE_ID = re.compile(r"^\| ((?:NFR|UX|SM)-\d+) +\|")
SPEC_REQUIREMENT = re.compile(rf"^### Requirement: ({ID})\b")
ROW = re.compile(rf"^\| *({ID}) *\|")
CODE = re.compile(r"`([^`]+)`")
INLINE_CODE = re.compile(r"`+[^`]*`+")
FENCE = re.compile(r"^\s*(`{3,}|~{3,})")
DOC_REFERENCE = re.compile(rf"\b(?:ADR-\d{{4}}|{ID}|PRD)\b")
LINK = re.compile(r"\]\(([^)\s]+)\)")
EXTERNAL = re.compile(r"^[a-z][a-z0-9+.-]*:", re.I)
ADR_FILENAME = re.compile(r"^ADR-(\d{4})-[a-z0-9-]+\.md$")
ADR_STATUS_LINE = re.compile(r"^- Status:\s*(.+)$")
ADR_LEADING_STATUS = re.compile(r"^([A-Za-z]+)\b")
ADR_INDEX_ROW = re.compile(r"^\|\s*\[(\d{4})\]\(\./([^)\s]+)\)\s*\|\s*(.+?)\s*\|\s*([^\s|]+)\s*\|$")
ADR_STATUSES = {"Proposed", "Accepted", "Rejected", "Superseded", "Deprecated"}

# The Markdown lint config names documents as examples of a Markdown style; this script and its
# test name the requirements document and need requirement IDs in their fixtures.
NOT_CODE = {
    ".markdownlint.jsonc",
    ".github/scripts/trace-check.py",
    ".github/tests/test_trace_check.py",
    "openspec/config.yaml",
}

KINDS = {"go-test", "bench", "vitest", "e2e", "script", "ci", "make", "manual"}
# A benchmark reports a number and fails no threshold; a manual check is a scenario for a person.
BY_HAND = {"bench", "manual"}


class Report:
    def __init__(self):
        self.errors = []
        self.warnings = []

    def error(self, where, message, fix=None):
        self.errors.append(f"{where}: {message}" + (f"\n  fix: {fix}" if fix else ""))

    def warning(self, message):
        self.warnings.append(message)


def spec_files(root, folder):
    return sorted(p for p in (root / folder).rglob("*.md") if "archive" not in p.relative_to(root / folder).parts)


def read_requirements(root, report):
    ticked, known = set(), set()
    nfr = []
    homes = {}

    def define(requirement, where):
        if requirement in homes:
            report.error(where, f"{requirement} is already defined in {homes[requirement]}", "give the new requirement the next free ID")
            return
        homes[requirement] = where
        known.add(requirement)

    for number, line in enumerate((root / PRD).read_text(encoding="utf-8").splitlines(), 1):
        if match := AC_LINE.match(line):
            define(match[2], f"{PRD}:{number}")
            if match[1] == "x":
                ticked.add(match[2])
        elif match := TABLE_ID.match(line):
            define(match[1], f"{PRD}:{number}")
            if match[1].startswith("NFR-"):
                nfr.append(match[1])
    for folder, built in ((SPECS, True), (CHANGES, False)):
        for path in spec_files(root, folder):
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if match := SPEC_REQUIREMENT.match(line):
                    where = f"{path.relative_to(root)}:{number}"
                    # A delta that modifies a built requirement repeats its header on purpose.
                    if not built and match[1] in homes and homes[match[1]].startswith(SPECS):
                        continue
                    define(match[1], where)
                    if built:
                        if match[1].startswith("NFR-"):
                            nfr.append(match[1])
                        else:
                            ticked.add(match[1])
    return known, ticked, nfr


def read_rows(root):
    rows = []
    on_purpose = False
    for number, line in enumerate((root / INDEX).read_text(encoding="utf-8").splitlines(), 1):
        if line.startswith("## "):
            on_purpose = line.strip() == ON_PURPOSE
        if not ROW.match(line):
            continue
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        rows.append((number, cells, on_purpose))
    return rows


def check_target(root, kind, path, target):
    """Returns the reason the check cannot be found, or None."""
    file = root / path
    if not file.is_file():
        return f"file {path} does not exist"
    text = file.read_text(encoding="utf-8")
    if kind in ("go-test", "bench"):
        found = re.search(rf"^func {re.escape(target)}\(", text, re.M)
    elif kind == "ci":
        found = re.search(rf"^  {re.escape(target)}:\s*$", text, re.M)
    elif kind == "make":
        found = re.search(rf"^{re.escape(target)}:", text, re.M)
    else:
        found = target in text
    return None if found else f"{target!r} is not found in {path}"


def check_on_purpose(where, cells, known, report):
    if len(cells) != 3:
        report.error(where, f"the row has {len(cells)} cells", "write `| ID | Scenario | Why by hand |`")
        return False
    if not cells[1] or not cells[2]:
        report.error(where, "a check by hand on purpose names the scenario and the reason", "fill Scenario and Why by hand")
        return False
    if cells[0] not in known:
        report.error(where, f"{cells[0]} is not defined in {PRD} or {SPECS}", "fix the ID or remove the row")
        return False
    return True


def check_rows(root, rows, known, report):
    covered, gated, on_purpose, owed = set(), set(), set(), []
    for number, cells, deliberate in rows:
        where = f"{INDEX}:{number}"
        if deliberate:
            if check_on_purpose(where, cells, known, report):
                covered.add(cells[0])
                on_purpose.add(cells[0])
            continue
        if len(cells) != 4:
            report.error(where, f"the row has {len(cells)} cells", "write `| ID | Kind | File | Check |`")
            continue
        requirement, kind, file_cell, check = cells
        if requirement not in known:
            report.error(where, f"{requirement} is not defined in {PRD} or {SPECS}", "fix the ID or remove the row")
            continue
        if kind not in KINDS:
            report.error(where, f"unknown kind {kind!r}", f"use one of {', '.join(sorted(KINDS))}")
            continue
        covered.add(requirement)
        if kind not in BY_HAND:
            gated.add(requirement)
        if kind == "manual":
            if file_cell or not check:
                report.error(where, "a manual check has no file and describes the scenario", "empty the File cell, describe the scenario in Check")
            owed.append(requirement)
            continue
        path, target = CODE.fullmatch(file_cell), CODE.fullmatch(check)
        if not path or not target:
            report.error(where, "File and Check are written in backticks", "write `path` and `name`")
            continue
        if reason := check_target(root, kind, path[1], target[1]):
            report.error(where, reason, "point the row at the check that exists, or remove the row")
    return covered, gated, on_purpose, owed


def by_number(ids):
    return sorted(set(ids), key=lambda i: (i.split("-")[0], int(i.split("-")[1])))


def check_coverage(covered, gated, ticked, nfr, on_purpose, owed, report):
    missing = sorted(ticked - covered, key=lambda i: int(i.split("-")[1])) + [i for i in nfr if i not in covered]
    required = len(ticked) + len(nfr)
    report.warning(f"coverage: {required - len(missing)} of {required} ticked criteria and NFRs have a check in {INDEX}")
    if missing:
        report.warning(f"without a check: {', '.join(missing)}")
    if by_hand := sorted(covered - gated):
        report.warning(f"checked only by hand, not in CI: {', '.join(by_hand)}")
    if on_purpose:
        report.warning(f"checked by hand on purpose: {', '.join(by_number(on_purpose))}")
    if owed:
        report.warning(f"manual checks owed outside the section on purpose: {', '.join(by_number(owed))}")
    return missing


def tracked_code(root):
    files = subprocess.run(["git", "ls-files", "-z"], cwd=root, capture_output=True, check=True).stdout
    for name in files.decode().split("\0"):
        if name and not name.endswith(".md") and name not in NOT_CODE:
            yield name


def check_code(root, report):
    found = False
    for name in tracked_code(root):
        try:
            text = (root / name).read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if match := DOC_REFERENCE.search(line):
                found = True
                report.error(f"{name}:{number}", f"code refers to the document {match[0]}")
    if found:
        report.error(
            "code references above",
            "a document ID in code goes stale when the document changes and says nothing without opening it",
            f"say what breaks and why instead; a requirement links to its check in {INDEX}, a decision names the code in its ADR Validation section",
        )


def iter_markdown_lines(path):
    fence = None
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if match := FENCE.match(line):
            marker = match[1]
            if fence is None:
                fence = (marker[0], len(marker))
                continue
            if marker[0] == fence[0] and len(marker) >= fence[1] and not line.strip().strip(marker[0]):
                fence = None
                continue
        if fence is None:
            yield number, line


def check_links(root, report):
    """Checks relative links across specs, open changes, ADRs and the PRD, and rejects links from
    ADRs into unarchived change folders that move when archived."""
    resolved_root = root.resolve()
    groups = [
        *(("spec", p) for folder in (SPECS, CHANGES) for p in spec_files(root, folder)),
        *(("adr", p) for p in (sorted((root / ADRS).glob("*.md")) if (root / ADRS).is_dir() else ())),
        *((("prd", root / PRD),) if (root / PRD).is_file() else ()),
    ]
    for group, path in groups:
        for number, line in iter_markdown_lines(path):
            clean = INLINE_CODE.sub("code", line)
            for match in LINK.finditer(clean):
                raw = match[1]
                if EXTERNAL.match(raw) or raw.startswith("#"):
                    continue
                target = unquote(raw.split("#")[0])
                if not target:
                    continue
                resolved = path.parent / target
                where = f"{path.relative_to(root)}:{number}"
                if not resolved.exists():
                    report.error(
                        where,
                        f"the link {raw} points at nothing",
                        "write the path relative to this file",
                    )
                    continue
                if group == "adr":
                    try:
                        rel = resolved.resolve().relative_to(resolved_root)
                    except ValueError:
                        rel = None
                    if rel is not None and rel.parts[:2] == ("openspec", "changes") and len(rel.parts) > 2 and rel.parts[2] != "archive":
                        report.error(
                            where,
                            f"ADR links to the unarchived change {raw}",
                            "link to openspec/specs/<domain>/spec.md, the issue, or openspec/changes/archive/... after archiving",
                        )


def check_adrs(root, report):
    """Checks ADR filenames, leading status values, and synchronization with docs/adr/README.md."""
    adr_dir = root / ADRS
    index_path = root / ADR_INDEX
    adr_files = sorted(adr_dir.glob("ADR-*.md")) if adr_dir.is_dir() else []
    if not adr_files and not index_path.is_file():
        return

    statuses = {}
    by_number = {}
    for path in adr_files:
        where = str(path.relative_to(root))
        name_match = ADR_FILENAME.match(path.name)
        if not name_match:
            report.error(where, f"ADR filename {path.name!r} does not match ADR-NNNN-short-title.md", "rename the file to ADR-NNNN-short-title.md")
        else:
            num = name_match[1]
            if num in by_number:
                report.error(where, f"ADR-{num} duplicates {by_number[num]}", "take the next free four-digit number")
            else:
                by_number[num] = where

        leading_status = None
        status_line_no = None
        for number, line in iter_markdown_lines(path):
            if match := ADR_STATUS_LINE.match(line):
                status_line_no = number
                word = ADR_LEADING_STATUS.match(match[1].strip())
                leading_status = word[1] if word else ""
                break
        if leading_status is None:
            report.error(where, "missing `- Status:` metadata line", f"add `- Status:` with one of {', '.join(sorted(ADR_STATUSES))}")
        elif leading_status not in ADR_STATUSES:
            report.error(
                f"{where}:{status_line_no}",
                f"invalid ADR status {leading_status!r}",
                f"use one of {', '.join(sorted(ADR_STATUSES))}",
            )
        else:
            statuses[path.name] = leading_status

    if not index_path.is_file():
        report.error(ADR_INDEX, "ADR index file is missing", f"create {ADR_INDEX} listing every ADR")
        return

    indexed = set()
    for number, line in iter_markdown_lines(index_path):
        stripped = line.strip()
        if not stripped.startswith("|") or re.match(r"^\|\s*(?:ADR\b|---)", stripped):
            continue
        where = f"{ADR_INDEX}:{number}"
        match = ADR_INDEX_ROW.match(stripped)
        if not match:
            report.error(where, "malformed ADR index row", "write `| [NNNN](./ADR-NNNN-title.md) | Title | Status |`")
            continue
        num, target_name, _title, index_status = match.groups()
        target_name = unquote(target_name)
        if not target_name.startswith(f"ADR-{num}-"):
            report.error(where, f"index number {num} does not match target {target_name}", "align the four-digit number with the filename")
        if target_name in indexed:
            report.error(where, f"{target_name} is listed more than once in {ADR_INDEX}", "keep one row per ADR")
        indexed.add(target_name)
        if index_status not in ADR_STATUSES:
            report.error(where, f"invalid status {index_status!r} in {ADR_INDEX}", f"use one of {', '.join(sorted(ADR_STATUSES))}")
        elif target_name in statuses and statuses[target_name] != index_status:
            report.error(
                where,
                f"index status {index_status!r} disagrees with {ADRS}/{target_name} ({statuses[target_name]!r})",
                f"sync the status in {ADR_INDEX} with `- Status:` in {ADRS}/{target_name}",
            )

    for path in adr_files:
        if path.name not in indexed:
            report.error(
                ADR_INDEX,
                f"{path.name} is missing from {ADR_INDEX}",
                f"add a row for {path.name} to {ADR_INDEX}",
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--strict-coverage", action="store_true", help="fail when a ticked criterion or an NFR has no check")
    args = parser.parse_args()

    report = Report()
    known, ticked, nfr = read_requirements(args.root, report)
    covered, gated, on_purpose, owed = check_rows(args.root, read_rows(args.root), known, report)
    missing = check_coverage(covered, gated, ticked, nfr, on_purpose, owed, report)
    check_code(args.root, report)
    check_links(args.root, report)
    check_adrs(args.root, report)
    if args.strict_coverage and missing:
        report.error(INDEX, f"{len(missing)} requirements have no check", "add a row per requirement")

    for warning in report.warnings:
        print(warning)
    for error in report.errors:
        print(f"::error::{error}")
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main())
