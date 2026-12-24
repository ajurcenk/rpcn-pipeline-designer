# Reading source at the user's tag

Read this at Step 4, and only when Steps 2–3 leave a claim open: no
`list`, `fields` or `lint` output and no curated fact in its range
settles it. A claim the binary or an in-range fact settles is never read
from source. Source is the third source, after the binary and the
curated facts (`references/answer.md`, Ranking).

## The calls

1. **The component's file:** `source <category> <component>`, with the
   category and name as in Step 2's `list`, once for each component the
   open claim is about.
2. **At most 5 more files per question,** all calls together:
   `source --path <repo> <path>`, each a file along the code path from a
   file you already fetched to the claim (for a `dedupe` on a cache: the
   cache's add, then the `dedupe` processor). `<repo>` is `connect` or
   `benthos`; an import of `github.com/redpanda-data/benthos/v4/<dir>` is
   `benthos`, at `<dir>`. Never a `--path` before the component's file is
   fetched, and never a path that no fetched file leads to.
3. **Nothing else:** no WebFetch, no other URL, no shell download, no Read
   of a checkout. The tag is always the binary's own; there is no flag
   for another.

**Bloblang functions and methods are not in the source index.** A claim
about one that Steps 2–3 leave open is `[not known]` with no `source`
call: what would settle it is the function's or method's source at
`v<version>`.

## What a call gives

`data` holds `repo`, `tag`, `benthos_version`, `path`, `url`, `licence`,
`text` and `index_pin`.

- **Exit 0:** read `data.text`. A claim it settles is labelled
  `[source <data.repo> <data.tag>]`: `[source connect v4.123.0]`, or for
  a benthos file the benthos tag connect's `go.mod` pins, such as
  `[source benthos v4.86.0]`. Cite the file once, after its first label,
  as (`<data.repo>`, `<data.path>`). State only what the file shows: a
  step it hands to a library or another file you didn't fetch is
  `[not known]`.
- **A `source <category> <component>` call whose `data.index_pin` is set
  and differs from `binary.version`:** the index has no entry for this
  exact version. Say which pin's index found the file (a `--path` call
  has `index_pin` `null`, and gets no such line):
  `Found through the source index of <index_pin>, read at <data.tag>.`
- **Exit 2:** never stops the run, and never makes it `blocked`. The
  claim the call would settle is `[not known]`:
  - `component not indexed` (an index miss), or `file not found` from a
    `--path` call: what would settle it is the component's source at
    `v<version>` (Gaps in `references/answer.md`);
  - any other error (no network or a TLS failure, rate limited, tag not
    found, over the size cap, a file that doesn't register the component):
    name its `errors[].message` beside the claim.

  Only that claim is open: every other claim is still answered from the
  binary and the in-range facts, with its label (`references/answer.md`,
  No network).
- **A file that doesn't settle it:** after the component's file and at
  most 5 `--path` files, the claim is `[not known]`, with the files read
  in its Checked line.

## Licence

`data.licence` decides what you may show of a file:

- `RCL` (the Redpanda Community License) or `unknown` (no licence line,
  read as RCL): paraphrase in your own words. Quote nothing beyond
  identifiers: field, function and type names. Paraphrase means new
  wording: never reuse a phrase of the file's code comments or text,
  even without quotation marks. Say the file is paraphrased because of
  its licence.
- `Apache-2.0` (a connect file) or `MIT` (every benthos file): you may
  quote a few short lines, naming the file.

## Conflicts

When a fetched file says something other than a curated fact in its
range about the same claim, the fact wins (`references/answer.md`,
Ranking): state the fact's claim, then the conflict line. When the fact
is outside its range, source wins, and the reply says the fact is out of
range.

## Promotion

An answer that rests on source alone is a candidate fact for the
maintainers: its issue text may say so. Nothing is written to the repo
or the project.
