# Pipeline files

Every file sits beside the pipeline, in `<dir>/` (AD-6).

## Resources file

When the pipeline uses a resource (a cache, rate limit, or a shared input,
processor or output), define it in `<dir>/<name>.resources.yaml`
(`<name>.resources.yml` for a `.yml` pipeline), not in the pipeline:

```yaml
cache_resources:
  - label: lookup
    redis:
      url: ${REDIS_URL}
```

- Top-level keys: `cache_resources`, `rate_limit_resources`,
  `input_resources`, `processor_resources`, `output_resources`. Each is a
  list of `label` plus one component.
- A `dedupe` cache the request names and `list caches` lists: its entry
  in `caches.md` decides (with no entry, use it as asked, with no claim
  about how it behaves, and a `Not settled` line, as `questions.md` says;
  for any cache but `memory`, the request's window
  is intent only).
  Under "Drops repeats" or "Drops repeats only with a caveat", use it,
  and say a caveat in the reply. Under "Lets every repeat through", such
  as `redpanda` (`caches.md`, `dedupe-redpanda-lets-repeats-through`),
  use `memory` instead, and say why in one line of the reply. When the
  entry's Proof is a source reading, the reply says the fact is read
  from the source, not run.
- A `redpanda` cache, for any use, needs a compacted topic (`caches.md`,
  `redpanda-cache-reads-the-whole-partition`), which the cache doesn't
  make (`caches.md`, `redpanda-cache-sets-no-topic-config`): the reply
  says to create it first, with
  `rpk topic create <topic> -c cleanup.policy=compact`. Lint can't check
  this.
- The pipeline refers to it by label, such as `resource: lookup` in a
  `cache` processor.
- The reply says to pass the file with `-r` to `run` and `test`, as in
  `rpk connect run -r <dir>/<name>.resources.yaml <dir>/<pipeline>`:
  without it, `run` stops before any message. `lint` passes without it.
- Check the component's fields with `fields caches <component>` (or its own
  category): they come without the `cache_resources[]` wrapper.
- If the resources file already exists, never write over it: ask in the
  one round (`questions.md`), or in headless mode stop with `blocked` as
  for the pipeline.

## Bloblang files

A `mapping` processor whose mapping is more than 3 lines goes in its own
file, `<dir>/<name>.<label>.blobl`, so rpcn-test can check it against
samples. A mapping of 3 lines or less, such as `root = this`, stays inline.

- `<label>` is the processor's `label`, short snake_case (such as `enrich`).
  Give the processor that `label`.
- The file holds only the Bloblang, with no YAML around it.
- The pipeline loads it with `from` and a path from the project root, as
  `blobl-files.md` (in this folder) says, such as
  `mapping: 'from "./pipes/orders.enrich.blobl"'`.
- Keep non-deterministic values out of the `.blobl`: anything from
  `now()`, `timestamp_unix()`, `uuid_v4()` or a random function goes in a
  separate inline `mapping` of 3 lines or less, right after the one that
  loads the file, so rpcn-test can sample the file. That mapping starts
  from an empty root, so keep the message:

  ```yaml
      - label: stamp
        mapping: |
          root = this
          root.received_at = now()
  ```
- Only `mapping` processors: a `mutation`, a `branch` or `workflow`
  processor's inner mappings, and mappings inside an input or output stay
  inline.
- In a `branch`'s `result_map`, read a key the branch set with
  `metadata("<key>")`, not `@<key>` (see `failure-modes.md`).
- Lint checks the file through the pipeline, so Step 6 needs no extra
  command.
- If the `.blobl` file already exists, never write over it: ask in the
  one round (`questions.md`), or in headless mode stop with `blocked` as
  for the pipeline.
- Never move an existing pipeline's inline mapping into a `.blobl` file,
  unless a test report proposes it or a change request asks for it
  (`change.md`).
- rpcn-test writes `<name>.samples.json`; rpcn-author never writes it.

## Env vars and `.env.example`

- Every secret, password, token, address or URL that differs per
  environment is `${NAME}` in the YAML, never an inline value. Use
  `${NAME:default}` only for a non-secret default.
- Lint reads an unset var as empty. On a field lint needs, such as a
  `redpanda` input's `consumer_group`, write `${NAME:default}` with a
  non-secret default, such as `${CONSUMER_GROUP:signups}`, even when the
  design note shows a bare `${NAME}`. Use an inline value only for a value
  that is the same in every environment. Only a field lint fails on gets a
  default: an address lint accepts empty stays `${NAME}`, as above. A
  secret, password or token never gets a default: it
  stays `${NAME}`. If such a field is one lint needs, keep `${NAME}` and
  ask in Step 5's round (headless: stop, `blocked`, question in
  `open_questions`).
- Lint the file as it stands: never pass `--env-file`, and never write an
  env file or set env values to make lint pass.
- Names are upper snake case, such as `REDIS_URL`.
- List every name in `<dir>/.env.example`, one `NAME=` line each with no
  value, under a `#` comment saying what it is:

  ```text
  # Redis URL for the lookup cache, such as redis://localhost:6379
  REDIS_URL=
  ```

- One `.env.example` serves every pipeline in the folder. If it exists, read
  it and add only the missing names; never remove or change a line.
- Add every file written, `.blobl` files too, to the status block's
  `artifacts`.
