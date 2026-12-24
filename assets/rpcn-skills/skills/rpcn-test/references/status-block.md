# Status block

## Newer binary (both modes)

This applies in interactive and headless runs alike. When Step 1's `binary`
call gives `data.newer_than_refs: true`, say this right after Step 1, before
reading any other reference, then go on as usual (never ask about it):

`Redpanda Connect <binary.version> is newer than <refs_version>, the release these skills' references were checked against; a component, field or error message added since may be missing from them.`

`<binary.version>` is `binary.version` and `<refs_version>` is
`data.refs_version`, from that call. Headless, the same line goes in
`open_questions` verbatim. It never makes the run `blocked`, never changes
`reason`, and never stops the run. When `newer_than_refs` is false or
missing (`refs_version: null` included), say nothing about it.

## The block (headless only)

In headless mode, end the reply with exactly one fenced `json` block, then
nothing:

```json
{"status": "<complete|blocked>", "skill": "rpcn-test", "reason": null, "artifacts": [], "checks": {"lint": "<pass|fail|skipped>", "tests": "<pass|fail|skipped>"}, "open_questions": []}
```

Fill it this way:

- `status`: `blocked` (with `reason` the first error) only after an exit 2
  in Steps 1–4 (but the design note's `hash --check`, `blobl`, `run` and
  `test`, which `design-check.md`, `samples.md`, `dry-run.md` and
  `unit-tests.md` handle) or a report that stays not ready; otherwise
  `complete`, even when lint, a sample, the dry run, a unit test or the
  Design check fails.
- `checks.lint`: `pass`, `fail`, or `skipped` when lint did not run.
- `checks.tests`: the Bloblang samples (`samples.md`), the dry run
  (`dry-run.md`), the unit tests (`unit-tests.md`) and the Design check
  (`design-check.md`) together: `fail` when any sample row is `fail`, the
  dry run failed, any unit test case failed or any Design check row is
  `mismatch`; `pass` when at least one of them ran and none failed;
  `skipped` when none ran (a `Not run` section did not run). There is no
  separate key for the Design check (AD-8 has only `lint` and `tests`).
- `artifacts`: the report path and, when written or edited in this run
  (an `(applied by rpcn-test)` fix), the samples file and
  `<dir>/<name>_benthos_test.yaml`; or `[]`.
- Questions go in `open_questions`, with a not-ready design note's reason,
  each component behaviour nothing settles (`report-writing.md`: `Not
  settled: <the question>. Ask rpcn-explain.`) and the newer-binary
  warning (above), when given. A `Not settled` line never blocks.
