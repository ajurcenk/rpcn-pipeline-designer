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
{"status": "<complete|blocked>", "skill": "rpcn-explain", "reason": null, "artifacts": [], "checks": {"lint": "skipped", "tests": "skipped"}, "open_questions": []}
```

Fill it this way:

- `status`: `blocked` only when Step 1's `binary` call exits 2 (no binary,
  or one below 4.100.0); `reason` is its first `errors[].message`. Every
  other run is `complete`, with `reason` `null`: an exit 1 or 2 from
  `list`, `fields`, `lint` or `source`, a fact outside its range and a
  `not known` claim never block.
- `artifacts`: always `[]`. rpcn-explain writes no file.
- `checks.lint`: `pass` (exit 0) or `fail` (exit 1) only when Step 2 linted
  a file the user named; else `skipped` (a lint that exited 2 included).
- `checks.tests`: always `skipped`.
- `open_questions`: one line per `not known` claim, as `Not known: <claim>
  (would settle it: <what>)`; plus the newer-binary warning (above), when
  given. `[]` when every claim was settled.
