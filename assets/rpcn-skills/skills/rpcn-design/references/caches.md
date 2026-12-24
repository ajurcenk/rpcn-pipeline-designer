# Caches

Which caches let a `dedupe` processor drop a repeat, what the `redpanda` cache's topic needs, and when that cache's writes reach the topic.

## How `dedupe` uses a cache

### dedupe-cache-error-follows-drop-on-err
- **Claim:** When the cache's add fails, `dedupe` drops the message while `drop_on_err` is on; with it off, the message goes on.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_error_follows_drop_on_err
- **Sources:** redpanda-data/benthos

### dedupe-outlasting-cache-breaks-at-least-once
- **Claim:** The `dedupe` processor's description warns that a distributed cache voids at-least-once delivery: the cache keeps a key even when its message never left the pipeline, so after an output outage and a restart that message is lost.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_description_warns_at_least_once
- **Sources:** redpanda-data/benthos, https://docs.redpanda.com/redpanda-connect/components/processors/dedupe/ (read 2026-12-05)

## Drops repeats

### dedupe-memory-drops-repeats
- **Claim:** A `dedupe` on a `memory` cache drops a message whose key the cache already holds, and the first message with that key goes on.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_pattern_dedupe_drops_a_seen_key
- **Sources:** redpanda-data/benthos

### dedupe-lru-drops-repeats
- **Claim:** A `dedupe` on an `lru` cache drops a repeat.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_lru
- **Sources:** redpanda-data/benthos

### dedupe-ttlru-drops-repeats
- **Claim:** A `dedupe` on a `ttlru` cache drops a repeat.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_ttlru
- **Sources:** redpanda-data/benthos

### dedupe-file-drops-repeats
- **Claim:** A `dedupe` on a `file` cache drops a repeat.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_file
- **Sources:** redpanda-data/benthos

### dedupe-multilevel-drops-repeats
- **Claim:** A `dedupe` on a `multilevel` cache over two `memory` caches drops a repeat.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_multilevel
- **Sources:** redpanda-data/benthos

### dedupe-redis-drops-repeats
- **Claim:** A `dedupe` on a `redis` cache drops a repeat: the cache's add is one atomic set-if-absent, which reports a key it holds.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `redis`: connect internal/impl/redis/cache.go, benthos internal/impl/pure/processor_dedupe.go
- **Sources:** redpanda-data/connect, redpanda-data/benthos

### dedupe-insert-if-absent-caches-drop-repeats
- **Claim:** A `dedupe` on a `memcached`, `couchbase`, `nats_kv` or `aws_dynamodb` cache drops a repeat: each cache's add is one atomic insert-if-absent, which reports a key it holds.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `memcached`, `couchbase`, `nats_kv`, `aws_dynamodb`: connect internal/impl/memcached/cache.go, connect internal/impl/couchbase/cache.go, connect internal/impl/nats/cache_kv.go, connect internal/impl/aws/dynamodb/cache.go, benthos internal/impl/pure/processor_dedupe.go
- **Sources:** redpanda-data/connect, redpanda-data/benthos

## Drops repeats only with a caveat

### dedupe-mongodb-needs-a-unique-key-field
- **Claim:** A `dedupe` on a `mongodb` cache drops a repeat only when the collection rejects a duplicate `key_field` (a unique index on it): the cache's add reports a held key only from the database's duplicate-key error.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `mongodb`: connect internal/impl/mongodb/cache.go, benthos internal/impl/pure/processor_dedupe.go
- **Sources:** redpanda-data/connect, redpanda-data/benthos

### dedupe-sql-needs-a-unique-key-and-duplicate-key-error
- **Claim:** A `dedupe` on a sql cache drops a repeat only when the key column is unique and the database's error for a duplicate contains `duplicate key` (as PostgreSQL's does). Another database's duplicate error is an add error of another kind, which `drop_on_err` decides.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `sql`: connect internal/impl/sql/cache_sql.go, benthos internal/impl/pure/processor_dedupe.go
- **Sources:** redpanda-data/connect, redpanda-data/benthos

### dedupe-cloud-store-check-then-write
- **Claim:** A `dedupe` on an `aws_s3` or `gcp_cloud_storage` cache drops a repeat, but the cache's add checks for the key and then writes it, so two messages with the same key at the same time can both go on.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `aws_s3`, `gcp_cloud_storage`: connect internal/impl/aws/s3/cache.go, connect internal/impl/gcp/cache_cloud_storage.go, benthos internal/impl/pure/processor_dedupe.go
- **Sources:** redpanda-data/connect, redpanda-data/benthos

## Lets every repeat through

### dedupe-redpanda-lets-repeats-through
- **Claim:** A `dedupe` on a `redpanda` cache drops no repeat: the cache's add writes a record without reading the topic, so it never reports a key it holds.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `redpanda`: connect internal/impl/kafka/cache_redpanda.go, benthos internal/impl/pure/processor_dedupe.go
- **Sources:** redpanda-data/connect, redpanda-data/benthos

### dedupe-ristretto-lets-repeats-through
- **Claim:** With `drop_on_err: false`, a `dedupe` on a `ristretto` cache drops no repeat.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_ristretto
- **Sources:** redpanda-data/connect

### dedupe-noop-lets-repeats-through
- **Claim:** With `drop_on_err: false`, a `dedupe` on a `noop` cache drops no repeat.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** binary test: RealBinaryCommandsTest.test_fact_dedupe_cache_noop
- **Sources:** redpanda-data/benthos

## The `redpanda` cache's topic and writes

### redpanda-cache-reads-the-whole-partition
- **Claim:** For any use of a `redpanda` cache (a `cache` processor lookup as well as a `dedupe`), a read scans the key's whole partition from the start, and the cache's description says to compact the topic (`cleanup.policy=compact`) because only each key's latest record is needed. The cache has no TTL: the topic's retention decides how long a key stays.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `redpanda`: connect internal/impl/kafka/cache_redpanda.go
- **Sources:** redpanda-data/connect

### redpanda-cache-sets-no-topic-config
- **Claim:** A `redpanda` cache sets no topic config. When `allow_auto_topic_creation` is on, the client creates a missing topic with the cluster's defaults: the cache doesn't make it compacted.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `redpanda`: connect internal/impl/kafka/cache_redpanda.go
- **Sources:** redpanda-data/connect

### redpanda-cache-writes-wait-for-the-produce
- **Claim:** A `redpanda` cache's `set`, `add` and `delete` each produce one record, keyed by the cache key, to the cache's topic, and return only once that produce has finished: acknowledged by the broker, or failed, and the call returns the failure. The cache sets no acks option, so the client's default applies: every in-sync replica must acknowledge the record (`acks=-1`). `delete`'s record has no value: a tombstone. A key's partition comes from a hash of the key, so the key keeps its partition while the topic's partition count is unchanged.
- **Applies to:** 4.100.0–4.123.0
- **Proof:** source reading of `redpanda`: connect internal/impl/kafka/cache_redpanda.go, connect internal/impl/kafka/franz_client.go, connect go.mod
- **Sources:** redpanda-data/connect; twmb/franz-go `pkg/kgo/producer.go` (`ProduceSync`), `pkg/kgo/config.go` (the default acks) and `pkg/kgo/partitioner.go` (`StickyKeyPartitioner`), at the version connect's go.mod pins (v1.20.7 at connect v4.100.0, v1.22.2 at v4.123.0)
