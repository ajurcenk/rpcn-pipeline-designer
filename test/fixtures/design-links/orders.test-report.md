---
artifact: test-report
format: test-report@2
pipeline: orders
status: ready
produced_by: rpcn-test@0.1.0
rpcn_version: 4.112.0
inputs:
  - file: orders.yaml
    sha256: 5671a87c95a44ffdabcc844a038dc403f6a75826f3c2305e7efb4317fe7f917c
updated: 2026-12-01
---

**Verdict:** pass

## Summary

- Lint: pass
- Design check: 2 ok, 1 deviation-recorded, 0 mismatch

## Design check

| section | finding | result |
|---|---|---|
| Input | Reads orders from stdin | ok |
| Error handling | Retries, then drops | ok |
| Delivery and ordering | `max_in_flight: 8`, as the Deviations row records | deviation-recorded |
