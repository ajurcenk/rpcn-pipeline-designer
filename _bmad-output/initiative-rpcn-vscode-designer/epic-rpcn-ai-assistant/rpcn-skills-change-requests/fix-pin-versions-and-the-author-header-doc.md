# Change request: one set of tested pins, and rpcn-author carries the hand-off header rules

> **Status (2026-12-24): landed in rpcn-skills `ec6aa38`** (bundled since story 84). One newest pin everywhere (`REFS_VERSION = "4.123.0"`, the references name the floor and the newest pin); rpcn-author's `shared.txt` maps `handoff-header.md`; rpcn-author's and rpcn-test's copies go in the temp folder the host names (such as a `TMPDIR` its prompt gives), else `/tmp` (rpcn-skills `520e76b`). The extension keeps its own TMPDIR prompt line (`tmpDirRule`): it names that folder. Nothing left to send.

## Context

The Redpanda Connect VS Code extension bundles rpcn-skills `3b66fdbaa5d4f0bc933b1b7f76145efbdba54afa` (its story 8.16). The extension's review of that copy found two inconsistencies inside the skills themselves. The extension never edits the skills, so they come here.

## 1. The skills disagree on which binary versions are tested

- `skills/rpcn-design/references/patterns.md` says a pattern is "proved by a test on both pins, 4.100.0 and 4.117.0".
- `skills/rpcn-author/references/questions.md` says "both pins, 4.100.0 and 4.120.0".
- `rpcn_check.py` sets `REFS_VERSION = "4.120.0"  # the newest pin`.

**Asked:** one newest pin everywhere (4.120.0, per `REFS_VERSION`), or name the pins once in a shared file the references point to.

## 2. rpcn-author writes a hand-off file but has no copy of the header rules

- `skills/rpcn-author/references/change-format.md` (line 9) says "Its header follows `handoff-header.md`".
- rpcn-author's `shared.txt` maps no `handoff-header.md`; only rpcn-design and rpcn-test carry it.
- Before change mode, rpcn-author only read hand-off files and edited a note's Deviations rows. With change mode (`references/change.md` §5) it writes `<name>.change.md` itself, with a header.

**Asked:** add `handoff-header.md` to rpcn-author's `shared.txt`, so the skill has the header syntax it is told to follow.

## 3. Temp files under `/tmp`

- `references/change.md` §4 writes each changed file to `<system temp dir>/rpcn-author-${CLAUDE_SESSION_ID}/`, and says "`<system temp dir>` is `/tmp` … never run a command to learn the temp dir".
- rpcn-test does the same for its dry run (see `rename-the-samples-file.md`, item 2).
- A host that confines writes (the VS Code extension denies writes outside the workspace except its own temp folder) has to override this in its prompt.

**Asked:** use `$TMPDIR` when it is set, and fall back to `/tmp` only when it is not, in both skills.

## Done when

- The pins named in the references match `REFS_VERSION`.
- rpcn-author's `shared.txt` maps `handoff-header.md`.
- rpcn-author's and rpcn-test's temp copies go under `$TMPDIR` when it is set.
