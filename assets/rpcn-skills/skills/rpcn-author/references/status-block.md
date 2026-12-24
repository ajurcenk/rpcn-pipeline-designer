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
{"status": "<complete|blocked>", "skill": "rpcn-author", "reason": null, "artifacts": [], "checks": {"lint": "<pass|fail|skipped>", "tests": "skipped"}, "open_questions": []}
```

Fill it this way:

- `status`: `blocked` (with `reason`) only after:
  - an exit 2, except from Step 2's note check (not ready, below) and
    `change.md` §5's check on an existing proposal (it is written over)
  - an existing file on a write request (an existing pipeline stops at
    Step 2: nothing is written)
  - a component the binary doesn't list, or no listed one that fits
    (`reason` names it)
  - lint still failing after 3 revisions (`reason` the first error; not
    in change mode: a diff whose copy still fails is `(unverified)`, the
    run ends `complete` with `checks.lint: fail`)
  - a report or change proposal that is not ready (`reason` says why:
    draft, or an input changed or missing since it was hashed)
  - a change proposal written as `draft`, with a `[blocking]` item
    (`change.md`; `reason` names it)
  - a request to apply a design change with no ready note (`change.md`
    §1; `reason` says no note, or not ready and why)

  Otherwise `complete`. A pick made in place of a question
  (`questions.md`) never blocks: the run ends `complete`, with each pick
  in `open_questions`. A proposed change that can't be applied doesn't
  block: the run ends `complete`, with that item in `open_questions`.
  Neither does a design note that is missing or not ready (AD-8): with a
  not-ready note the run ends `complete`, `reason` stays `null`, and
  `open_questions` holds one line saying the note is not ready and why.
  The one exception is a request to apply a design change, which ends
  `blocked` (above).
- `checks.lint`: `pass`, `fail`, or `skipped` when lint did not run.
- `checks.tests`: `skipped`.
- `artifacts`: every file written or edited, as paths from the project root,
  or `[]`. A change proposal rpcn-author writes is listed (change mode
  writes only it). Never the test report, or a proposal being applied:
  rpcn-author doesn't edit them. A design note
  is listed only when Deviations rows were added to it.
- Questions, each pick from `questions.md` (`Assumed: …`), each
  component behaviour nothing settles (`questions.md`: `Not settled: <the
  question>. Ask rpcn-explain.`), and the newer-binary warning (above), go
  in `open_questions`. A `Not settled` line never blocks.
