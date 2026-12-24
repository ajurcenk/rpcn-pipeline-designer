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
{"status": "<complete|blocked>", "skill": "rpcn-design", "reason": null, "artifacts": [], "checks": {"lint": "skipped", "tests": "skipped"}, "open_questions": []}
```

Fill it this way:

- `status`: `blocked` (with `reason`) only after:
  - an exit 2 in Step 1, 3 or 4 (`reason` the first error)
  - a Step 2 `hash --check` exit 2 other than not-found: the note's
    header is bad (`reason` the first error; nothing is written). This
    holds for a re-run too: never repair a header by rewriting the note.
  - an existing design note at Step 2 that the request doesn't ask to
    change (`reason` names it; nothing is written). A re-run
    (`rerun.md`) over a note whose check exited 0 or 1 is not blocked
    by the note it rewrites.
  - a Step 6 `hash --check` that still fails after 2 fixes of the header
  - a `[blocking]` open decision naming rpcn-explain (`questions.md`, "A
    component question nothing settles"), a re-run's included: the note
    is still written as `draft` and listed in `artifacts`, and `reason`
    is that decision's question, naming rpcn-explain. An open component
    question the design depends on counts as a missing required input
    (AD-8), so it makes the run `blocked` and wins over every rule that
    says `complete` or never `blocked` (such as SKILL.md Step 2's named
    pipeline that doesn't exist, or a `draft` note)

  Otherwise `complete`. A pick made in place of a question never blocks.
  Neither does a `draft` note with any other `[blocking]` open decision:
  the run ends `complete`, and that item goes in `open_questions`.
- `checks.lint` and `checks.tests`: always `skipped`. rpcn-design writes
  no pipeline, so nothing is linted or tested.
- `artifacts`: the note, as a path from the project root, when it was
  written (a re-run's rewrite included); else `[]`.
- `open_questions`: one line per open decision: `Assumed: <pick>
  (<question>)` for each `[non-blocking]` pick, and the question for each
  `[blocking]` one; plus the newer-binary warning (above), when given.
