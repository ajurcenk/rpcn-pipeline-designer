# Change request: rpcn-test writes no unit tests for a pipeline with no processors

> **Status (2026-12-24): not landed in rpcn-skills `ec6aa38`** (bundled since story 84). rpcn-skills filed it as its backlog bug 22 (`ec6aa38` itself adds only that backlog file); `skills/rpcn-test/references/unit-tests.md` is unchanged on it (first seen at `122429a`). The extension's assistant shows the result as a failing report and a failing test file in the Testing view.

## Context

The Redpanda Connect VS Code extension's RPCN AI Assistant runs `rpcn-test` (`/test`) on a pipeline the assistant built. The run writes `<name>_benthos_test.yaml` and `<name>.test-report.md`. The extension's Testing view then runs the test file with `rpk connect test`.

## The problem

A pipeline with only an `input` and an `output` (no `pipeline:` key, so no `pipeline.processors`) gets unit tests that cannot run. Its report is a **fail**, though nothing is wrong with the pipeline.

Seen on 2026-12-23 with `demo_83.yaml`. It was built by rpcn-author from a ready design note: "generate 5 JSON messages with an id and a timestamp and print them to stdout".

```yaml
input:
  generate:
    mapping: |
      root.id = uuid_v4()
      root.timestamp = now()
    interval: ""
    count: 5

output:
  fallback:
    - stdout: {}
    - file:
        path: demo_83.dlq.jsonl
```

rpcn-test wrote `demo_83_benthos_test.yaml` with two pass-through cases, each with `target_processors: /pipeline/processors`. `rpk connect test` fails before either case runs:

```
failed to execute test target: test case 0 failed: failed to initialise processors '/pipeline/processors': failed to resolve case processors from 'demo_83.yaml': pipeline: key not found in mapping
```

The report says:
- **Verdict:** fail
- Unit tests: 0 passed, 2 failed
- Lint: 0 errors, Dry run: passed, Design check: 3 ok

Its one Proposed change adds `pipeline: processors: []` to the pipeline. The rule in `unit-tests.md` (l.11–13) says rpcn-test never edits the pipeline to make it testable: "the cases fit the pipeline as it is". This proposal changes the pipeline only to suit tests the skill chose to write.

**Why:** `unit-tests.md` section 1, "When it does not run" (l.15–25), lists only "Lint has errors" and "Intent is unclear". The case template says "`target_processors: /pipeline/processors` always" (l.66). Nothing covers a pipeline with no processors to target.

## Requested change

In `skills/rpcn-test/references/unit-tests.md`:

1. **Section 1, a third case.** No `pipeline.processors`: the pipeline has no `pipeline:` key, or its `processors` is empty. Then:
   - the section is one line, `Not run: no pipeline processors to test.`;
   - the Summary line is `Unit tests: not run`;
   - no `<tests>` file is written, and the verdict and `checks.tests` are unaffected, as for the other two cases.

   Input and output processors are not tested (l.66–67), so there is nothing for a case to check.
2. **Section 2, an existing `<tests>` file.** When the file exists for such a pipeline, still run it, as section 2 says. But when every case fails to resolve `/pipeline/processors` because the pipeline has no processors, the fix check says so. It proposes removing the cases, or targeting what exists. It never proposes adding an empty `pipeline:` to the pipeline.
3. **The fix check** (`fix-check.md`). No Proposed change adds an empty `pipeline:` or `processors: []` to a pipeline only to make unit tests resolve.

## What must not change

- A pipeline with processors gets its cases exactly as today: `target_processors: /pipeline/processors`, with the same file, format and verdict rules.
- The report format (`test-report-format.md`) and the status block stay as they are; `Unit tests: not run` is an existing Summary value.
- rpcn-test stays the only writer of `<tests>` (AD-6).

## How to check it

1. **No processors:** `rpcn-test` on the `demo_83.yaml` above, which has a ready design note and a passing dry run. No `demo_83_benthos_test.yaml` is written. Unit tests reads `Not run: no pipeline processors to test.`. The verdict is pass, with no Proposed change to the pipeline.
2. **Empty processors:** the same with `pipeline: { processors: [] }` gives the same result.
3. **With processors:** an existing eval pipeline with `pipeline.processors` gets its cases unchanged, so the existing evals pass.
4. **Existing file:** a `<tests>` file left over for a no-processors pipeline runs. Its report's fix proposes removing or retargeting the cases, never editing the pipeline.

## Reference

- Extension: the RPCN AI Assistant's `/test` (epic 8, the Test turn and its report card). Seen during the story 83 manual check.
- Skills: `skills/rpcn-test/references/unit-tests.md`: section 1 (l.15–25), the "never edits the pipeline" rule (l.11–13), and the target rule (l.66). Also `skills/rpcn-test/references/fix-check.md`.
