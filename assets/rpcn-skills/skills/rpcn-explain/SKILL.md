---
name: rpcn-explain
description: 'Answers a question about Redpanda Connect components and their fields, and only a question: a request to design, build, write, change, lint or test a pipeline is never one, even when it names a cache, a dedupe or a component (use rpcn-design, rpcn-author or rpcn-test). Answers from the user''s rpk connect binary and curated facts proved on a version range, never from memory: whether two components work together, which fits a need, what a field or its default does. Labels each claim (binary, curated fact, source or not known), offers an issue text for each unsettled claim, and writes no file. Use when the user says "can the redpanda cache back a dedupe", "which cache survives a restart", "what does drop_on_err do", "what is the default of this field", "does this Redpanda Connect component support …", "which Redpanda Connect cache should I use for …" or "rpcn-explain". Not for checking the binary or its version (rpcn-test), Bloblang language questions, or Kafka itself (brokers, Kafka Connect, Kafka Streams).'
compatibility: "Requires rpk with Redpanda Connect >= 4.100.0, and uv."
license: Apache-2.0
metadata:
  plugin-version: "0.1.0"
  rpcn-refs-version: "4.123.0"
---

# rpcn-explain

Answers a question about components and their fields. Write and edit no
file. Read a pipeline file only when the user names it. Never answer from
memory, and never read docs or the web (no WebFetch, no docs tools):
each claim comes from the binary, a curated fact or source fetched by
`rpcn_check source` (Step 4), or is `not known`.

One `uv run …/rpcn_check.py` command per Bash call: no `cd`, `&&`, `;`,
variables, `cat` or heredocs. Use Read for files. Never `run` or
`blobl`, and `source` only at Step 4.

**Headless** when the prompt says unattended, headless or
non-interactive, or a script reports `data.headless: true`: never ask,
end with the status block.

## Step 1: Check the binary

```bash
uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py binary
```

Unexpanded `${CLAUDE_SKILL_DIR}`: use this folder's absolute path.

Calls print JSON. Keep `binary.version` for every label. **Exit 2**:
stop, answer nothing, show each `errors[].message` (headless: `blocked`).

`newer_than_refs` true: warn as `references/status-block.md` says.

## Step 2: Ask the binary

For each component the question names or implies (a cache to back a
`dedupe`: the `caches` it weighs, and `dedupe`):

```bash
uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py list <category>
uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py fields <category> <component>
```

`<category>` is `inputs`, `processors`, `outputs`, `caches`,
`rate-limits`, … Exit 1 from `fields`: the binary has no such component;
say so, with `data.components` as close matches. A file the user names
and asks to check:

```bash
uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py lint <file>
```

Exit 2 here never stops the run: the claim it would settle is `not
known`, with its error.

## Step 3: Read the facts

Read `references/answer.md`, `references/caches.md`,
`references/outside-services.md`, `references/failure-modes.md` and
`references/failure-modes-design.md` in one turn. Use a fact only as `references/answer.md` says.

## Step 4: Read source, only for an open claim

Skip this step when Steps 2–3 settle every claim. Otherwise read
`references/source.md`, then fetch as it says: the component's file,
then at most 5 more files along the code path.

```bash
uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py source <category> <component>
uv run ${CLAUDE_SKILL_DIR}/scripts/rpcn_check.py source --path <repo> <path>
```

Exit 2 never stops the run: the claim is `not known`, with its error.

## Step 5: Answer

Answer as `references/answer.md` says: each claim with its label, and
each `not known` claim with what would settle it and an issue text.

## Next

- To design a pipeline from the answer: rpcn-design.
- To write or change a pipeline with it: rpcn-author.
- To lint or test a pipeline: rpcn-test.
- A `not known` claim: file its issue text if you choose, re-ask later.
- Binary missing or old: fix, re-run.

## Status block (headless only)

End with exactly one fenced `json` block, then nothing, as
`references/status-block.md` says.
