# Failure modes

Known Redpanda Connect pitfalls this skill watches for, each with how to spot it, why it happens, the fix, and its GitHub issue.

## `@` in a `branch`'s `result_map` reads the old message

- **Symptom:** after a `branch`, a field or metadata key the `result_map` copies with `@<key>` comes out `null`, although the branch's processors set that key.
- **Cause:** in a `result_map`, `@<key>` reads the metadata of the message as it was before the branch, not the branch's result. `metadata("<key>")` reads the branch's result. A maintainer calls this intended behaviour.
- **Fix:** in the `result_map`, read a key the branch set with `metadata("<key>")`, not `@<key>`, as in `meta status = metadata("status")`.
- **Source:** https://github.com/redpanda-data/connect/issues/2293
- **Fixed in:** open
