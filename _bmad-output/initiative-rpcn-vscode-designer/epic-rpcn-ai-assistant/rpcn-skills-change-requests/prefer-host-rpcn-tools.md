# Change request: the skills call the host's `rpcn_*` tools when it offers them

> **Status (2026-12-24): not landed in rpcn-skills `ec6aa38`** (bundled since story 84): no skill names the host's `rpcn_*` tools. Open, not yet sent; send first. Until it lands, only a prompt hint (`PREFER_TOOLS_RULE`) steers the agent to the extension's in-process `rpcn_*` tools.

## Context

The Redpanda Connect VS Code extension's RPCN AI Assistant (AD-26, epic 8) runs `rpcn-design`, `rpcn-author` and `rpcn-test` through the Claude Agent SDK. Its story 8.4 adds eight tools to the agent, served in process by the extension as `mcp__rpcn__rpcn_*`:

| Tool | Runs |
|---|---|
| `rpcn_binary` | `rpcn_check.py binary` |
| `rpcn_list` | `rpcn_check.py list <category> [--status]` |
| `rpcn_fields` | `rpcn_check.py fields <category> <component>` |
| `rpcn_lint` | `rpcn_check.py lint <file>... [--resources] [--env-file]` |
| `rpcn_blobl` | `rpcn_check.py blobl <mapping> [--input \| --samples] [--env-file]` |
| `rpcn_run` | `rpcn_check.py run <config> --bounded --input <file> [--resources] [--env-file] [--timeout]` |
| `rpcn_test` | `rpcn_check.py test <target> [--resources] [--env-file]` |
| `rpcn_hash` | `rpcn_check.py hash [<file>...] [--check <handoff.md>]` |

Each one runs the skill's own bundled `rpcn_check.py` with `uv`, on the binary the editor resolved, and returns the script's JSON envelope (SCHEMA.md, schema 1) unchanged. The arguments have the same names as the script's (`envFile` for `--env-file`). `rpcn_run` is always bounded.

## The problem today

At the current pinned copy (`3afb844`), the three skills call the checker only through the shell: `uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py <subcommand> …`, one command per Bash call. In a host such as the extension, that costs:
- the agent improvises variations (`2>&1 | head -200`, `cd … &&`, `2>/dev/null`). Each one is a shell command the host has to judge, and often an approval card the user must answer;
- each call is a "Ran a shell command" row instead of a check with its result;
- a variation can run another binary than the one the user chose in the editor.

The extension's prompt already tells the agent to prefer the tools. But the skills' own text says `uv run …`, and it is read later and in more detail, so the agent still often takes the shell.

## Requested change

In each of `rpcn-design`, `rpcn-author` and `rpcn-test`, add one rule next to the "one `uv run …/rpcn_check.py` command per Bash call" rule:

> When the host offers `rpcn_*` tools (such as `mcp__rpcn__rpcn_lint`), call them instead of `uv run …/rpcn_check.py`: the tool of the same subcommand, with the same arguments. Their result is the same envelope. Where no such tool is offered, run the script as below.

1. **Where:** each SKILL.md's command rule (`rpcn-design` l.16, `rpcn-author` l.12, `rpcn-test` l.12). The command blocks stay as they are: they still document the subcommands and their arguments.
2. **How it reads:** like the existing "When the host offers a question tool (`AskUserQuestion`), ask … with it instead" rule in `references/questions.md` (`rpcn-design` l.66, `rpcn-author` l.69). The host is detected from the tools offered, not from any setting.
3. **`run`:** the host's `rpcn_run` is always bounded. A skill step that needs an unbounded run, if there is one, keeps the shell form.
4. **Reading the result:** nothing changes. The tool's text is the envelope as the script prints it, so every "read `ok`, `errors`, `data`…" instruction applies as written. A tool call refused by the host (a path outside the workspace) is an envelope with `ok: false` and one error, like the script's usage errors.

## What must not change

- Without the tools (Claude Code on its own, the headless evals), the skills run `uv run …/rpcn_check.py` exactly as today.
- The envelope and `SCHEMA.md` stay as they are.
- `rpcn_check.py` stays the only code that runs `rpk connect` (AD-2, AD-4): the host's tools run it, they do not replace it.

## How to check it

1. **With the tools offered** (the extension's assistant, or an eval host that serves `mcp__rpcn__rpcn_*` wrapping the script): a design run and an author run call `rpcn_binary`, `rpcn_list`, `rpcn_fields`, `rpcn_lint` and `rpcn_hash` through the tools, and make no `uv run …rpcn_check.py` shell call.
2. **Without them:** the existing evals pass unchanged, still running the script through the shell.
3. **A trigger-neutral check:** the rule changes no skill's description, so the trigger evals are unchanged.

## Reference

- Extension: AD-26, epic 8 and story 8.4, "The rpcn tool layer, in process" (`rpcn-vscode-byoc-plugin`, `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/`).
- Skills: `skills/rpcn-design/SKILL.md`, `skills/rpcn-author/SKILL.md`, `skills/rpcn-test/SKILL.md` (the command rule), `references/questions.md` (the question-tool rule this follows), `tools/shared/rpcn_check/SCHEMA.md` (the envelope).
