# Change request: rpcn-test writes its samples to a file the editor does not use

> **Superseded (2026-12-08) by backlog story 73** (`_bmad-output/backlog/story-a-test-runs-samples-can-be-added-to-each-mappings-test-mapping-samples.md`): the extension's panel moved to `<name>.mapping-samples.json` instead, and rpcn-test keeps `<name>.samples.json`. No change to rpcn-test is needed; do not send this request.

## Context

The Redpanda Connect VS Code extension has a Bloblang test panel (ticket 4.9, AD-22). It keeps each config's samples in one JSON file beside the config: `<name>.samples.json` for `<name>.yaml` or `<name>.yml`. Its shape is the panel's own:

```json
{
  "version": 1,
  "mappings": [
    { "label": "enrich", "selected": "small order", "samples": [{ "name": "small order", "content": "{\"id\":\"o1\"}", "meta": {} }] }
  ]
}
```

The extension's RPCN AI Assistant (AD-26, epic 8) runs `rpcn-test` on the same pipelines (story 9, "the Test hand-off"). `rpcn-test` writes its Bloblang samples to the same name, `<dir>/<name>.samples.json`, in its own format, `samples@1` (`references/samples-format.md`):

```json
{ "format": "samples@1", "pipeline": "<name>", "mappings": { "<name>.<label>.blobl": [ … ] } }
```

## The problem today

The two files share one name and differ in shape:
- When the panel's file exists, `rpcn-test` reads it as `samples@1`. `rpcn_check.py blobl --samples` rejects it (exit 2), and `references/samples.md` section 2 tells the skill to fix the file's shape and run again. That fix would overwrite the user's saved panel samples.
- When `rpcn-test` writes its file first, the panel cannot read it, and the user's next saved sample overwrites the skill's file.

The extension now protects the panel's file in an assistant run (story 9): a Write or Edit of a `<name>.samples.json` in the panel's format is denied, with "This file holds the Bloblang test panel's samples." So for a pipeline with panel samples, `rpcn-test` can no longer write or run any sample. Its Bloblang samples rows end as `fail` rows with the deny as the reason, and its verdict is `fail` for a reason that has nothing to do with the pipeline.

## Requested change

Give `rpcn-test`'s samples file a name of its own, such as `<name>.rpcn-samples.json` (the exact name is the skills project's choice; it must not end in `.samples.json`).

1. **`references/samples-format.md`:** the file name, its first line and the example's `example-file:` marker.
2. **`references/samples.md`, `blobl-files.md`, `dry-run.md`, `unit-tests.md`, `fix-check.md`, `test-report-format.md`, `status-block.md`:** every `<name>.samples.json`.
3. **`SKILL.md`:** the `blobl … --samples <dir>/<name>.samples.json` command line.
4. **`rpcn_check.py` and its tests:** nothing needs to change if the script takes any `--samples` path. If it derives the name anywhere, follow the new name.
5. **The format stays `samples@1`:** only the file name changes. Nothing else reads the old name: rpcn-test is the file's only writer and reader (AD-6).
6. **An old `samples@1` file under the old name**, from an earlier run: optional. The skill may read it once and write it under the new name. It must never write the old name.

## What must not change

- `samples@1`'s shape and rules, and `rpcn_check.py blobl --samples`'s behaviour.
- The test report's format: a `test-report@2` report names the samples file only in its reply and `artifacts`, never as an input.

## How to check it

1. A test run on a pipeline with a `.blobl` and no samples file writes `<name>.rpcn-samples.json` (or the chosen name) and never `<name>.samples.json`.
2. A test run beside an existing panel file `<name>.samples.json` (`{"version": 1, "mappings": [...]}`) leaves it byte-identical and still runs its samples from its own file.
3. The existing evals pass with the new name.

## Related: the temporary folder

`references/dry-run.md` (l.15–17) and `references/fix-check.md` (l.9–13) put the dry run's and the fix checks' copies under `<system temp dir>/rpcn-test-${CLAUDE_SESSION_ID}/`, with `<system temp dir>` fixed as `/tmp` and "never run a command to learn the temp dir". The extension sets the agent's `TMPDIR` to a folder of its own (in its storage, emptied at each run start) and denies writes anywhere else outside the workspace, `/tmp` included; its prompt names that folder. A rule such as "use `$TMPDIR` when the host sets it, else `/tmp`" would let the skill follow the host without the prompt. This is optional, and can be a change request of its own.

## Reference

- Extension: AD-22 (the samples file), AD-26, epic 8 and story 9, "Test hand-off" (`rpcn-vscode-byoc-plugin`, `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-test-hand-off-plan.md`); the panel's format is `src/core/samples.ts`.
- Skills: `skills/rpcn-test/references/samples-format.md`, `samples.md`, `dry-run.md`, `fix-check.md`, `SKILL.md`.
