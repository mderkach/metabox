"""Writes the Codex and Antigravity MCP configs from .mcp.json and checks the shared skill links.

Claude Code reads .mcp.json itself; the other clients cannot, so they get generated copies.
With --check nothing is written: the script fails when a copy differs from .mcp.json
or a skill in .agents/skills has no working link in .claude/skills.
"""

import argparse
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[2]
SOURCE = ".mcp.json"
ANTIGRAVITY = ".agents/plugins/metabox/mcp_config.json"
CODEX = ".codex/config.toml"
CODEX_MARKER = f"# The [mcp_servers.*] tables below are written from {SOURCE} by `make harness`; edit {SOURCE}."
PRINT_WIDTH = 120
KNOWN_KEYS = {"type", "command", "args", "env", "url", "headers"}
VARIABLE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
BARE_KEY = re.compile(r"^[A-Za-z0-9_-]+$")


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


def check_skill_links(problems):
    shared = root / ".agents/skills"
    links = root / ".claude/skills"
    for skill in sorted(shared.iterdir()):
        if not skill.is_dir() or skill.name.startswith("."):
            continue
        link = links / skill.name
        if not link.is_symlink() or link.resolve() != skill.resolve():
            problems.append(f".claude/skills/{skill.name}: link it to ../../.agents/skills/{skill.name}, Claude Code reads only .claude/skills")
    for link in sorted(links.iterdir()):
        if link.is_symlink() and not link.exists():
            problems.append(f".claude/skills/{link.name}: the link points nowhere")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="fail on drift instead of writing")
    args = parser.parse_args()

    problems = []
    servers = read_servers(problems)
    expected = {
        ANTIGRAVITY: antigravity_config(servers),
        CODEX: codex_config(servers, problems),
    }
    check_skill_links(problems)

    for path, content in expected.items():
        target = root / path
        if target.exists() and target.read_text() == content:
            continue
        if args.check:
            problems.append(f"{path}: differs from {SOURCE}, run `make harness`")
        elif not problems:
            target.write_text(content)
            print(f"wrote {path}")

    if problems:
        raise SystemExit("\n".join(problems))
    print("Agent configs match .mcp.json; shared skills are linked for Claude Code.")


main()
