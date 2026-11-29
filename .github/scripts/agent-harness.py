"""Writes the Codex and Antigravity MCP configs from .mcp.json and checks harness integrity.

Claude Code reads .mcp.json itself; the other clients cannot, so they get generated copies.
With --check nothing is written: the script fails on MCP drift, broken or incomplete shared
skills, or broken relative links and anchors from project AGENTS.md routers. Size budgets for
AGENTS.md chains (24 KiB) and editable SKILL.md files (12 KiB) emit warnings without failing.
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote

root = Path(__file__).resolve().parents[2]
SOURCE = ".mcp.json"
ANTIGRAVITY = ".agents/plugins/metabox/mcp_config.json"
CODEX = ".codex/config.toml"
CODEX_MARKER = f"# The [mcp_servers.*] tables below are written from {SOURCE} by `make harness`; edit {SOURCE}."
PRINT_WIDTH = 120
KNOWN_KEYS = {"type", "command", "args", "env", "url", "headers"}
VARIABLE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
BARE_KEY = re.compile(r"^[A-Za-z0-9_-]+$")

AGENTS_CHAIN_WARN_BYTES = 24 * 1024
SKILL_WARN_BYTES = 12 * 1024
EXCLUDED_ROUTER_DIRS = {".agents", ".claude", ".codex", ".omc", ".omx", "node_modules", "dist", "vendor"}
FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})")
LINK_RE = re.compile(r"!?\[[^\]]*\]\((<[^>]+>|[^)\s]+)(?:\s+\"[^\"]*\")?\)")
HEADING_RE = re.compile(r"^#{1,6}\s+(.+?)\s*$")
EXTERNAL_SCHEMES = ("http://", "https://", "mailto:", "file://", "customization://")


def read_servers(problems):
    servers = json.loads((root / SOURCE).read_text())["mcpServers"]
    for name, server in servers.items():
        unknown = set(server) - KNOWN_KEYS
        if unknown:
            problems.append(f"{SOURCE}: {name}: the generator does not know {sorted(unknown)}; teach it before using them")
        if server.get("type", "stdio" if "command" in server else "http") not in ("stdio", "http"):
            problems.append(f"{SOURCE}: {name}: only stdio and Streamable HTTP servers work in every client")
        if any("${" in value for value in server.get("env", {}).values()):
            problems.append(f"{SOURCE}: {name}: the shared generator supports only literal env values")
    return servers


def json_value(value, indent, column):
    """Matches oxfmt for MCP config objects and arrays."""
    pad = " " * indent
    if isinstance(value, dict):
        if not value:
            return "{}"
        items = []
        for key, item in value.items():
            prefix = f"{pad}  {json.dumps(key)}: "
            items.append(prefix + json_value(item, indent + 2, len(prefix)))
        return "{\n" + ",\n".join(items) + f"\n{pad}}}"
    if isinstance(value, list):
        items = [json.dumps(item) for item in value]
        inline = "[" + ", ".join(f"{{ {item[1:-1]} }}" if item.startswith("{") else item for item in items) + "]"
        if column + len(inline) + 1 <= PRINT_WIDTH:
            return inline
        items = [f"{pad}  {json_value(item, indent + 2, indent + 2)}" for item in value]
        return "[\n" + ",\n".join(items) + f"\n{pad}]"
    return json.dumps(value)


def antigravity_config(servers):
    out = {}
    for name, server in servers.items():
        if "command" in server:
            entry = {key: server[key] for key in ("command", "args", "env") if key in server}
        else:
            entry = {"url": server["url"]}
            headers = server.get("headers", {})
            if headers:
                entry["headers"] = headers
                variables = sorted({variable for value in headers.values() for variable in VARIABLE.findall(value)})
                if variables:
                    entry["variables"] = [{"name": variable} for variable in variables]
        out[name] = entry
    return json_value({"mcpServers": out}, 0, 0) + "\n"


def toml_key(key):
    return key if BARE_KEY.match(key) else json.dumps(key)


def toml_value(value):
    # A JSON string with its escapes is a valid TOML basic string.
    if isinstance(value, str):
        return json.dumps(value)
    if isinstance(value, list):
        return "[" + ", ".join(toml_value(item) for item in value) + "]"
    return "{ " + ", ".join(f"{toml_key(key)} = {toml_value(item)}" for key, item in value.items()) + " }"


def codex_table(name, server, problems):
    lines = [f"[mcp_servers.{toml_key(name)}]"]
    if "command" in server:
        lines += [f"{key} = {toml_value(server[key])}" for key in ("command", "args", "env") if key in server]
        return "\n".join(lines)
    lines.append(f"url = {toml_value(server['url'])}")
    literal, from_env = {}, {}
    for header, value in server.get("headers", {}).items():
        if header.lower() == "authorization" and value.startswith("Bearer "):
            token = VARIABLE.fullmatch(value.removeprefix("Bearer "))
            if token:
                lines.append(f"bearer_token_env_var = {toml_value(token[1])}")
                continue
        variable = VARIABLE.fullmatch(value)
        if variable:
            from_env[header] = variable[1]
        elif "${" in value:
            problems.append(f"{SOURCE}: {name}: Codex cannot expand the variable in header {header}")
        else:
            literal[header] = value
    if literal:
        lines.append(f"http_headers = {toml_value(literal)}")
    if from_env:
        lines.append(f"env_http_headers = {toml_value(from_env)}")
    return "\n".join(lines)


def codex_config(servers, problems):
    current = (root / CODEX).read_text()
    lines = current.splitlines()
    first = next((i for i, line in enumerate(lines) if line.startswith("[mcp_servers.")), len(lines))
    if any(line.startswith("[") and not line.startswith("[mcp_servers.") for line in lines[first:]):
        problems.append(f"{CODEX}: keep the [mcp_servers.*] tables at the end, the generator rewrites everything after them")
        return current
    head = [line for line in lines[:first] if line != CODEX_MARKER]
    while head and not head[-1].strip():
        head.pop()
    tables = [codex_table(name, server, problems) for name, server in servers.items()]
    return "\n".join(head) + f"\n\n{CODEX_MARKER}\n\n" + "\n\n".join(tables) + "\n"


def is_inside_root(path: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def is_restricted_path(rel: Path) -> bool:
    name = rel.name
    if name == ".env" or name.startswith(".env.") or ".local." in name or name.endswith(".local"):
        return True
    return rel.as_posix() == ".claude/settings.local.json"


def check_skill_links(problems, warnings, notes):
    shared = root / ".agents/skills"
    links = root / ".claude/skills"
    openspec_sizes = []
    for skill in sorted(shared.iterdir()):
        if not skill.is_dir() or skill.name.startswith("."):
            continue
        skill_md = skill / "SKILL.md"
        if not skill_md.is_file() or not is_inside_root(skill_md):
            problems.append(f".agents/skills/{skill.name}: missing readable SKILL.md")
        else:
            try:
                size = skill_md.stat().st_size
                skill_md.read_bytes()
            except OSError as exc:
                problems.append(f".agents/skills/{skill.name}/SKILL.md: cannot read ({exc})")
            else:
                if skill.name.startswith("openspec-"):
                    openspec_sizes.append((skill.name, size))
                elif size > SKILL_WARN_BYTES:
                    warnings.append(
                        f".agents/skills/{skill.name}/SKILL.md: {size} B exceeds {SKILL_WARN_BYTES} B editable skill budget"
                    )
        link = links / skill.name
        if not link.is_symlink() or not is_inside_root(link) or link.resolve() != skill.resolve():
            problems.append(
                f".claude/skills/{skill.name}: link it to ../../.agents/skills/{skill.name}, Claude Code reads only .claude/skills"
            )
    for link in sorted(links.iterdir()):
        if link.is_symlink() and (not link.exists() or not is_inside_root(link)):
            problems.append(f".claude/skills/{link.name}: the link points nowhere or outside the repository")
    if openspec_sizes:
        total = sum(size for _, size in openspec_sizes)
        max_name, max_size = max(openspec_sizes, key=lambda item: item[1])
        notes.append(f"generated OpenSpec skills ({len(openspec_sizes)}): total {total} B, max {max_name} ({max_size} B)")


def discover_routers():
    resolved_root = root.resolve()
    candidates = []
    if (root / ".git").exists():
        raw = subprocess.check_output(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "AGENTS.md", "**/AGENTS.md"],
            cwd=root,
        )
        candidates = [Path(item.decode()) for item in raw.split(b"\0") if item]
    else:
        for path in root.rglob("AGENTS.md"):
            candidates.append(path.relative_to(root))

    seen = set()
    routers = []
    for rel in sorted(candidates):
        if any(part in EXCLUDED_ROUTER_DIRS for part in rel.parts[:-1]):
            continue
        full = root / rel
        if not full.is_file() or not is_inside_root(full):
            continue
        key = full.resolve()
        if key in seen or key.parent != (resolved_root / rel).parent:
            continue
        seen.add(key)
        routers.append(rel)
    return routers


def slugify_heading(text: str) -> str:
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = text.strip().lower()
    text = re.sub(r"[^\w\s-]", "", text, flags=re.UNICODE)
    return re.sub(r"\s+", "-", text)


def markdown_headings(path: Path, cache: dict) -> set:
    if path not in cache:
        slugs = set()
        seen = {}
        in_fence = None
        for line in path.read_text(encoding="utf-8").splitlines():
            fence = FENCE_RE.match(line)
            if fence:
                marker = fence.group(1)[0]
                if in_fence is None:
                    in_fence = marker
                elif in_fence == marker:
                    in_fence = None
                continue
            if in_fence is not None:
                continue
            heading = HEADING_RE.match(line)
            if not heading:
                continue
            slug = slugify_heading(heading.group(1))
            count = seen.get(slug, 0)
            slugs.add(f"{slug}-{count}" if count else slug)
            seen[slug] = count + 1
        cache[path] = slugs
    return cache[path]


def check_router_links_and_budgets(problems, warnings):
    routers = discover_routers()
    router_map = {rel.parent: rel for rel in routers}
    headings_cache = {}
    resolved_root = root.resolve()

    for rel in routers:
        chain = []
        current = rel.parent
        while True:
            if current in router_map:
                chain.append(router_map[current])
            if current == Path("."):
                break
            current = current.parent
        chain_bytes = sum((root / item).stat().st_size for item in chain)
        if chain_bytes > AGENTS_CHAIN_WARN_BYTES:
            warnings.append(
                f"{rel.as_posix()}: AGENTS.md chain is {chain_bytes} B (exceeds {AGENTS_CHAIN_WARN_BYTES} B budget)"
            )

        full = root / rel
        in_fence = None
        for lineno, line in enumerate(full.read_text(encoding="utf-8").splitlines(), 1):
            fence = FENCE_RE.match(line)
            if fence:
                marker = fence.group(1)[0]
                if in_fence is None:
                    in_fence = marker
                elif in_fence == marker:
                    in_fence = None
                continue
            if in_fence is not None:
                continue

            for match in LINK_RE.finditer(line):
                raw_target = match.group(1)
                if raw_target.startswith("<") and raw_target.endswith(">"):
                    raw_target = raw_target[1:-1]
                if raw_target.startswith(EXTERNAL_SCHEMES):
                    continue
                if "#" in raw_target:
                    rel_part, anchor = raw_target.split("#", 1)
                else:
                    rel_part, anchor = raw_target, None
                rel_part = unquote(rel_part)
                anchor = unquote(anchor) if anchor is not None else None

                candidate = full if rel_part == "" else (full.parent / rel_part)
                try:
                    resolved = candidate.resolve()
                    target_rel = resolved.relative_to(resolved_root)
                except ValueError:
                    problems.append(f"{rel.as_posix()}:{lineno}: link escapes repository: {raw_target}")
                    continue

                if is_restricted_path(target_rel):
                    problems.append(f"{rel.as_posix()}:{lineno}: link targets personal or secret file: {raw_target}")
                    continue
                if not resolved.exists():
                    problems.append(f"{rel.as_posix()}:{lineno}: broken link target: {raw_target}")
                    continue
                if anchor and resolved.is_file() and resolved.suffix.lower() == ".md":
                    if anchor.lower() not in markdown_headings(resolved, headings_cache):
                        problems.append(f"{rel.as_posix()}:{lineno}: broken anchor #{anchor} in {target_rel.as_posix()}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="fail on drift instead of writing")
    args = parser.parse_args()

    problems = []
    warnings = []
    notes = []
    servers = read_servers(problems)
    expected = {
        ANTIGRAVITY: antigravity_config(servers),
        CODEX: codex_config(servers, problems),
    }
    check_skill_links(problems, warnings, notes)
    check_router_links_and_budgets(problems, warnings)

    for path, content in expected.items():
        target = root / path
        if target.exists() and target.read_text() == content:
            continue
        if args.check:
            problems.append(f"{path}: differs from {SOURCE}, run `make harness`")
        elif not problems:
            target.write_text(content)
            print(f"wrote {path}")

    for note in notes:
        print(f"info: {note}")
    for warning in warnings:
        print(f"warning: {warning}", file=sys.stderr)

    if problems:
        raise SystemExit("\n".join(problems))
    print("Agent configs match .mcp.json; shared skills and router links are valid.")


main()
