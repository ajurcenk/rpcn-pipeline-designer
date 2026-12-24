# Before writing: what only the user can decide

Read this before Step 5 writes the note, in every run. An existing note
that the request doesn't ask to change stops at Step 2: headless with no
question; interactive with one question, whether to update `<note>` (by
its path), and nothing written. With a question tool (see Rounds), ask
it as one question with two options, update it or leave it: "leave it"
ends the run with nothing written, and "update it" goes straight on to
the re-run. That question is not one of the two rounds below. A yes to
it is a request to change the note: a re-run (`rerun.md`) with the
original request as the change, which asks only what the change leaves
open.

## The four asks

Four choices change the pipeline and have no safe default. Ask each one
the request doesn't already answer, with the pick you would use:

1. **The failure target:** where a message goes that the sink fails to
   take (and one that fails processing, when the request processes).
   Pick: the `patterns.md` pattern 1 default (`<input topic>.dlq` on the
   input's system, else a file `<name>.dlq.jsonl`).
2. **The delivery guarantee:** at-least-once (failures retried or kept) or
   at-most-once (failures dropped, so no DLQ). Pick: at-least-once.
3. **Ordering:** must order hold, per key (which one) or overall? Pick: no
   ordering.
4. **The idempotency key:** can messages repeat, and if so which field
   identifies one? Pick: no dedupe.

The request answers an ask when it says what it needs: a named DLQ, topic,
table or file answers the failure target, and so does a DLQ asked for
without a name ("a dead-letter topic": its name is the pattern 1 default,
a `[non-blocking]` pick); a DLQ or retries also answer the
delivery guarantee (at-least-once); "drop" or "log and drop" answers both
(at-most-once, no DLQ). A request that says a choice isn't decided yet
("we haven't decided where failed messages go") has left it open: don't
ask it (see "A choice left open"). The same inferences hold for an answer
given in a round (a named DLQ answers delivery; "at-most-once" answers
the failure target): only an ask nothing settles is left open. In
describe mode (`describe.md`), the config's settings also answer an ask,
as that file's "The four asks, from the config" says.

Ask nothing else, but a component question nothing settles (below). Every
other choice (a retry count, a cache, a batch size, a file name) gets its
default from `patterns.md` or
`note-writing.md`. Never ask what the binary (Steps 3 and 4) or the
request already answers. A part of the flow that no listed component fits
is not a question: it is a `[blocking]` item (Step 4). With nothing to
ask, write without a question.

## Rounds (interactive)

At most two short rounds, after Steps 1 to 4 and before Step 5 writes:

- **Round 1** holds every open ask in one plain reply, one numbered item
  per ask, named by its label (failure target, delivery, ordering,
  duplicates, and component for a component question nothing settles,
  below), each followed by `My pick: <the answer you would use>`:

  ```
  1. Failure target: where should a message go when the API fails to take it? My pick: the Redpanda topic `parcels.dlq`.
  2. Delivery: at-least-once (failures retried or kept) or at-most-once (failures dropped)? My pick: at-least-once.
  3. Ordering: must order hold, per parcel or overall? My pick: no ordering.
  4. Duplicates: can events repeat, and if so which field identifies one? My pick: no dedupe.
  ```

  Then stop: write no file, and end the reply with the questions. No
  status block.

  When the host offers a question tool (`AskUserQuestion`), ask round 1
  with it instead: at most 4 questions per call (more calls in the same
  round if there are more), one question per open ask, its header the
  label (`Failure`, `Delivery`, `Ordering`, `Duplicates`, `Component`), 2 to 4 options
  with your pick first and labelled `(My pick)`, each with a one-line
  description, single choice. Read each answer, a chosen option or free
  text (an "Other" choice), as you would a typed reply: "After the
  answers" and "A choice left open" apply as written, so a "go ahead" is
  a pick and "not decided" or a skipped ask is left open. Don't stop:
  apply the answers, ask round 2 the same way only if an answer raised a
  new question, then write. Where no question tool is offered (a
  subagent, `claude -p`), use the numbered list and stop, as above.
- **Round 2** only for a new question an answer raised (such as a DLQ on
  a system the request hasn't described), in the same form. Never repeat
  a round 1 question. After round 2, write.

An answer that adds a part (a DLQ output, a `dedupe` and its cache, a
`max_in_flight`) is picked and checked with `list` and `fields` (Steps 3
and 4) before Step 5 writes.

## After the answers (interactive)

- **An answer** settles its choice: write it in its section as if the
  request had said it. It is not an open decision.
- **"Go ahead"**, or a pick the user accepts: write the pick in its
  section, and in Open decisions as `[non-blocking] <the question>?
  Picked: <the pick>.`, the pick in this file's words (`Picked: no
  dedupe.`). The failure target's line is exactly `[non-blocking] Where
  do failed messages go? Picked: <the DLQ> — the request named none.`
  (`patterns.md` pattern 1). The note stays ready. A request that already
  says to go ahead with your picks is that answer for every open ask: ask
  nothing, and write.

## A choice left open

In both modes. Interactive: the user skips an ask, says it isn't
decided, or the request says so. Headless: nothing in the request (in describe mode, or the
config) settles the ask (by the inferences in "The four asks"):

- **The failure target or the delivery guarantee** changes components (a
  DLQ output, a `fallback`). Write it as `[blocking] <the question>.` in
  Open decisions, and the note is `draft`. Interactive, name no
  destination; headless, the question may suggest the pattern 1 default
  (`[blocking] Where do failed messages go? (Suggested: <the DLQ>.)`).
  In describe mode, no Suggested destination: the config names none.
  Add no component for it: no DLQ output and no `fallback` row for an
  open failure target. Its section says the choice is open (see Open
  decisions).
- **Ordering or the idempotency key** changes one setting or one
  processor, so the pick is safe to build on: write it as `[non-blocking]
  <the question>? Picked: <the pick>.` in this file's words (`Picked: no
  dedupe.`), use the pick in its section, and the note stays ready.

## A component question nothing settles

In both modes. The outcome the request wants is intent: write it in its
section, in the request's words, whether the request states it or relies
on it. The only question is whether the component chosen to deliver it
does. That is settled by Steps 3 and 4 (what `list` and `fields`
report), a `caches.md` entry, or a `patterns.md` entry: its Note, written
as the entry says and claiming nothing beyond its Basis. A settled
outcome is no question, and the note can be ready:

- **No question:** "A message that fails is logged and dropped" is
  pattern 1's intent: write it as intent (no `fallback`, as `patterns.md`
  says), with no component chosen to carry it. Likewise "keep each
  customer's orders in order" (pattern 6's Note and its `max_in_flight:
  1` recommendation) and "failed writes go to the DLQ" (pattern 1's
  `fallback`).
- **A question:** "each key expires 24 hours after it is written", on a
  `nats_kv` cache: whether it honours the `ttl` the `cache` output gives
  it is a behaviour no `fields` output, `caches.md` entry or Basis
  settles.

When nothing settles it, never state it from memory, and never call
rpcn-explain yourself: it is an open decision naming rpcn-explain,
holding the exact question:

- **The request needs it** (it states or relies on the outcome, and the
  answer could change a component, or whether the pipeline does what the
  request asks): `[blocking] <the exact question>? (ask rpcn-explain).`
  The note is `draft`, and its section says the behaviour is not settled
  yet. An outcome the request says it can do without is not this case:
  see Else.
- **Else** (the design holds either way): an outcome the request states
  but says it can do without is written as `[non-blocking] <the exact
  question>? (ask rpcn-explain) Picked: <the pick>.`, the pick written as
  intent, with no claim about the behaviour. A component detail the
  request never states (the form a failed batch takes in the DLQ) is left
  out, or at most that line. The note stays ready.

**The design-time check (interactive).** A `[blocking]` one is an ask in
round 1, after the four asks, labelled `Component`, its pick the check:

```
5. Component: does the `nats_kv` cache honour the `ttl` the `cache` output gives it? No fact or binary call settles it. My pick: Check with rpcn-explain first.
```

With a question tool, its header is `Component`, and its options are
`Check with rpcn-explain first (My pick)` and `Leave it open`. On either,
a "go ahead" or a skip: write the note as `draft` with the `[blocking]`
decision above, and the reply's Next says, with the exact question: `Ask
rpcn-explain "<the question>", then re-run the design with its answer
("update <note>: rpcn-explain answered …").` An answer the user gives
themselves (free text) settles it: write it in its section as intent,
in their words ("you said …"). A request that already says to check with
rpcn-explain first (for any component question you can't settle) is that
pick: don't ask it, and write.

**Headless:** no offer. Write the `[blocking]` decision naming
rpcn-explain; the note is `draft`, and the run ends `blocked`
(`status-block.md`). A re-run given rpcn-explain's labelled answer
settles it (`rerun.md`, "An rpcn-explain answer").

## Headless

Never ask: the rounds and "After the answers" don't apply. Settle each of
the four asks from the request alone (in describe mode, or the
config), by the inferences in "The four
asks", then apply "A choice left open" to each one nothing settles: an
open failure target or delivery guarantee is `[blocking]` and the note is
`draft`; ordering or the idempotency key gets its pick as
`[non-blocking]`. A component question nothing settles is as above. Every
other choice gets its default. Write the note, and end with the status
block (a `draft` note still ends `complete`, but one with a `[blocking]`
decision naming rpcn-explain ends `blocked`).
