# Failure modes

Known Redpanda Connect pitfalls this skill watches for, each with how to spot it, why it happens, the fix, and its GitHub issue.

## Unordered processing renames the `redpanda` input's lag metric

- **Symptom:** on 4.100.0 up to the fix, a `redpanda` input with unordered processing turned on reports its consumer lag as `kafka_lag`, not `redpanda_lag`, so a dashboard or alert on `redpanda_lag` stops reporting.
- **Cause:** before 4.104.0 (seen on 4.100.0), the `redpanda` input's unordered processing reports lag under the `kafka_lag` name; with it off, the same input reports `redpanda_lag`.
- **Fix:** when a design weighs unordered processing on the `redpanda` input, say so: alert on both `redpanda_lag` and `kafka_lag`, or run 4.104.0 or later.
- **Source:** https://github.com/redpanda-data/connect/issues/4663
- **Fixed in:** 4.104.0
