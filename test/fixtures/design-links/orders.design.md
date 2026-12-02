---
artifact: design
format: design@1
pipeline: orders
status: ready
produced_by: rpcn-design@0.1.0
rpcn_version: 4.112.0
inputs: []
updated: 2026-12-01
---

# orders

## Delivery and ordering

Posts each order to the orders API.

## Error handling

Retries, then drops.

## Open decisions

- [non-blocking] Batch the posts? Picked: no batching.

## Deviations

| section | what | why | date | resolved |
|---|---|---|---|---|
| Delivery and ordering | The HTTP output uses `max_in_flight: 8` | The API needs parallel requests | 2026-12-01 | no |
