---
title: 'Try the latest rpcn-skills from GitHub'
type: 'feature'
ticket: '10'
created: '2026-12-01'
status: done
baseline_revision: '13956d9fd3bfa79c7f9308313478f1e4433b393b'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The assistant can only use the skills copy bundled with the extension, or a local checkout (`skillsPath`). A user cannot try newer rpcn-skills, such as ones that adopt the change requests, without a new extension release.

**Approach:** A `skillsSource` setting (`bundled`, `latest` or `path`) picks the copy. **Try the latest skills…** downloads the skills repository's newest commit into the extension's storage, checks it, shows its version and changes, and switches only when the user confirms. **Use the bundled skills** reverts. The view names the copy in use.

## Boundaries & Constraints

**Always:**
- **Settings** (`package.json`):
  - `redpandaConnect.assistant.skillsSource`: `bundled` (the default), `latest` or `path`. `path` reads the existing `skillsPath`, with 8.2's checks unchanged.
  - `redpandaConnect.assistant.skillsRepository`: `owner/name`, default `ajurcenk/rpcn-skills`. That is the epic's "a setting default in the code".
  - **Compatibility:** an empty `skillsPath` with `skillsSource: path` gives `badSkillsPath`. An old setup that set only `skillsPath` keeps working: when `skillsSource` is unset and `skillsPath` is set, the source is treated as `path`.
- **Try the latest skills…** (`redpandaConnect.assistant.tryLatestSkills`):
  1. Resolve the newest commit of the repository's default branch: `GET api.github.com/repos/<repo>/commits/HEAD`, with `Accept: application/vnd.github+json` and `User-Agent: rpcn-pipeline-designer`.
  2. Download its tarball (`codeload`/`tarball/<sha>`) with 8.2's proxy-aware `download` and `extractTarball`. Links, absolute paths and `..` are refused.
  3. Keep only `skills/` and `.claude-plugin/`. Check `SKILLS_CHECKOUT_FILES`, and `rpcn_check.py` in each skill.
  4. Read the copy's minimum binary from `rpcn_check.py`'s `MIN_VERSION_STR`, and compare it with the resolved binary.
  5. Show a modal confirm:
     - the short sha and date, and `plugin.json`'s version;
     - the changes, which are the commit titles between the copy in use and the new sha (`GET …/compare/<from>...<sha>`, at most 20, "…and N more");
     - "These skills run code on your machine (their checks run without asking)."
  6. Only on **Use these skills**: swap the copy into `<globalStorage>/rpcn-skills/<sha>/` (staging, then rename, as 8.2 does), record `{sha, date, version}` in `globalState`, set `skillsSource: latest` (Global), and remove older downloaded copies.
  7. **Cancel** keeps everything and deletes the staging.
- **Failures keep the current copy,** with a message naming why:
  - the network, an HTTP error or a rate limit;
  - a bad archive;
  - a missing skill file;
  - a binary older than the copy needs ("These skills need Redpanda Connect ≥ X; yours is Y");
  - nothing newer (the sha is the one in use: "You already use the latest skills").
- **Use the bundled skills** (`redpandaConnect.assistant.useBundledSkills`) sets `skillsSource: bundled`. The downloaded copy stays on disk until the next Try.
- **`skillsSource: latest` with no valid downloaded copy** (deleted, or never downloaded): `badSkillsPath` with a new problem, "No downloaded skills: run Try the latest skills…", and its button.
- **No switch during a run:** the source never changes while a run is going. The commands refuse with "Wait for the current request to finish."
- **The view:**
  - `skills` becomes `bundled`, `latest` or `local`;
  - a line: "Skills: latest (abc1234, 2 Dec)", "Skills: local copy", or none for bundled;
  - the start log names the copy.
- **The active copy only:** the shell rule and the rpcn tools use the active copy's dir (already true through `skillsDir`). A test proves that the bundled copy's `rpcn_check.py` asks when the latest copy is active.

**Never:**
- running a downloaded copy before the user confirms;
- downloading on its own, or on a schedule;
- editing the bundled copy;
- GitHub credentials;
- switching while a run is going.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error handling |
|---|---|---|---|
| TRY_OK | The fake GitHub has a newer sha and a valid tarball; confirm | The copy in storage; `skillsSource: latest`; the view line names the sha; the next run's `skillsDir` is it | — |
| TRY_CANCEL | Cancel at the confirm | Nothing changed; the staging removed | — |
| CHANGES | Compare returns 3 commits | The confirm lists the 3 titles | — |
| SAME | The latest sha is the one in use | "You already use the latest skills"; no download | — |
| NET_FAIL | A 500, a timeout or a 403 rate limit | A message; the current copy is kept | — |
| BAD_TAR | A link entry or a `..` path | Refused; the current copy is kept | — |
| MISSING | The tarball lacks `rpcn-test/SKILL.md` | "The download is not a skills copy"; kept | — |
| OLD_BINARY | `MIN_VERSION_STR` 4.130.0, binary 4.112.0 | The needs-newer message; kept | — |
| REVERT | Use the bundled skills | `skillsSource: bundled`; the line is gone | — |
| NO_COPY | `skillsSource: latest`, the copy deleted | `badSkillsPath` with the no-download text and its button | — |
| LEGACY_PATH | Only `skillsPath` set | Treated as `path` | — |
| BUSY | Try or Use during a run | Refused, with the wait text | — |
| ACTIVE_RULE | The latest copy is active; a Bash `uv run <bundled>/…/rpcn_check.py list` | Asks (not auto-allowed); the latest copy's is allowed | — |
| PROXY | An HTTPS proxy set | The download goes through it (8.2's agent) | — |

## Decisions (the user, 2026-12-01)

- **"Latest":** the newest commit on the repository's default branch (it has no tags or releases); the confirm says it is not a reviewed release.
- **Trust:** one confirm, showing the version, the changes and the warning that the skills run code. After that the copy is treated like the bundled one, and its `rpcn_check.py` is auto-allowed.
- **Plan size:** about 2,300 tokens, kept as one story.

</frozen-after-approval>

## Code Map

- **`src/adapters/vscode/assistantView.ts`:**
  - **The skills choice:** `SkillsCopy`/`SkillsChoice` (l.413-419) gain `latest`. `SKILLS_CHECKOUT_FILES` (l.422) is kept, and checks `rpcn_check.py` too.
  - **`skillsCopy`** (l.442) is kept for `path`. `skills()` (l.671-673) branches on the source.
  - **Elsewhere:** `access()` (l.681), the state (l.1070-1071), and the start log (l.1334).
- **`src/adapters/assistant/runtime.ts`:**
  - **Reused as they are:** `download` (l.431), `extractTarball` (l.804), `registryAgent` (l.394) and `usableRegistry` (l.212).
  - **Changes:** add a `headers` option to `download`, and a small `fetchJson` with the same agent and timeouts. Copy the swap and sweep pattern from `installRuntime` (l.833+).
- **New `src/adapters/assistant/skillsDownload.ts`** (no `vscode` import): the resolve, the download, the filter, the checks, the min-binary parse and the swap.
- **New `src/adapters/vscode/assistantSkills.ts`:** the two commands, the confirm modal, progress and `globalState`, after `assistantRuntime.ts` (l.44-59, l.111-113, l.136-138).
- **Protocol:** `AssistantSkills` (l.15) and its validator (l.833-834); `SkillsPathProblem` gains `noDownload`; the texts (l.438-448).
- **Webview:** the skills line (`AssistantView.tsx` l.279), and the `badSkillsPath` panel (l.91) with the new button.
- **`package.json`:** the two settings and the two commands (near l.115 and l.393).
- **Tests:**
  - **New `src/test/helpers/fakeGitHub.ts`,** after `fakeRegistry.ts` (`tarball()` l.59, `start` l.196): the commits/HEAD, compare and tarball routes; failure statuses; the rate-limit 403.
  - **99c:** a test per Matrix row.
  - **Unit:** the parse and the filter.

## Tasks & Acceptance

**Execution:**
- [x] `src/adapters/assistant/runtime.ts`, `skillsDownload.ts` (+ tests) -- fetch, download, filter, check, swap.
- [x] `src/adapters/vscode/assistantSkills.ts`, `assistantView.ts`, `package.json`, `src/extension.ts` -- the settings, the commands, the source choice, the view line.
- [x] `src/shared/assistantProtocol.ts`, `webview/src/assistant/AssistantView.tsx` (+ tests).
- [x] `src/test/helpers/fakeGitHub.ts`, `src/test/integration/suites/99c-assistant.ts` -- every Matrix row.
- [x] `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given the fake GitHub with a newer valid copy, when the user tries the latest skills and confirms, then the next run uses that copy, and its `rpcn_check.py` is the only one auto-allowed.
- Given the full stable suite, when it runs, then every earlier test passes.

## Implementation Notes

- `SKILLS_CHECKOUT_FILES` moved to `skillsDownload.ts` (re-exported by `assistantView.ts`) and is unchanged for `path`; the download also checks `SKILLS_SCRIPT_FILES` (each skill's `scripts/rpcn_check.py`).
- `extractTarball` gained a `keep` filter: entries outside `skills/` and `.claude-plugin/` are skipped after the path checks; a link is refused wherever it is.
- The tarball comes from `codeload.github.com/<repo>/tar.gz/<sha>` directly. The changes are since the downloaded copy in use, else since the bundled copy's `PIN` (also for a local copy, which has no known sha; never SAME then).
- `skillsSource: path` with an empty `skillsPath` is `badSkillsPath` with `notFound`. `SKILLS_PATH_FIX` now says "or run Use the bundled skills" (clearing `skillsPath` no longer reverts when `skillsSource` is set).
- The confirm is checked again against a run that started while it was up (refused with the wait text; the staging removed).
- A binary that is not `ok` is not compared with the copy's minimum.
- The record `{sha, date, version}` is `<globalStorage>/rpcn-skills/latest.json`, not `globalState` (CI 46788878728): VS Code's memento replaces its whole value on each storage echo, so an echo of an earlier write that lands late hands back a stale record (reproduced locally, 2 of 3 fast runs). The file is shared by every window, as the record must be.

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 7 findings. By verdict: medium 2, low 5. All are patched.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | After a switch, `installSkills` deletes every other downloaded copy, including one another window's run may be using | medium | patch | Global storage and the Global setting are shared by all windows; the busy check sees this window only. Patch: keep the copies; each window records the copy it uses (`rpcn-skills/<sha>.<pid>` record, as 8.6 does for sessions). At window start, delete copies that are neither the recorded latest nor in use by a live window. |
| 2 | On macOS the downloaded copy's path (`~/Library/Application Support/…`) has a space, so the shell rule's `\S+` script path never matches and every check of the latest copy asks | medium | patch | `RPCN_CHECK` in `rules.ts` l.66. Patch: accept a single- or double-quoted script path (use 8.5's quote-aware lexer), still realpath'd under the active copy; unit rows with a space in the path. |
| 3 | A deleted downloaded copy is not noticed until an unrelated post, so the view keeps "Skills: latest" | low | patch | Patch: recheck the copy when the view becomes visible and before each run; post when it changes. |
| 4 | An invalid `skillsRepository` silently falls back to the default repository | low | patch | Patch: Try refuses with "`skillsRepository` must be owner/name", and does not use the default. |
| 5 | `skillsSourceOf` honours a workspace value for an application-scope setting | low | patch | Patch: read only the user (global) value; drop the workspace precedence and its unit row. |
| 6 | The PROXY test never makes a successful request through the proxy, nor the tarball download | low | patch | Patch: a tunnelling fake proxy in front of the fake GitHub; assert that the API calls and the tarball went through it and the switch succeeded. |
| 7 | Use the bundled skills during a Try's download is accepted, and the Try's confirm can switch back to latest | low | patch | Patch: both commands refuse while a Try is in progress ("A download is in progress."). |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 timeout -k 15 900 xvfb-run -a npx vscode-test --label stable --grep "assistant"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. Run one at a time; never `--label floor`.
- `vsce package` and `check-vsix` -- expected: pass.

**Manual checks:**
- In the dev host, against the real GitHub:
  - Try the latest skills…, with its version and changes;
  - confirm; one real run on it;
  - Use the bundled skills.

### Orchestrator verification (final, 2026-12-01)

- `npm run compile` passed; `npm run test:webview` 517/517; `npm run compile-tests` passed.
- The full stable suite twice: both runs clean, 2093 passing and 1 pending each (15 min). `--label multiroot`: 15 passing. No floor run.
- `vsce package` and `check-vsix`: 65 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-01, the user, VS Code 1.143.1 dev host from `.vscode-test`, against the real GitHub (`ajurcenk/rpcn-skills`, head `3b66fdb`), tested with no issues:
  - Try the latest skills…, with the version, the commit titles and the warning in the confirm;
  - Use these skills, and the "Skills: latest (…)" line;
  - one real run on the downloaded copy;
  - "You already use the latest skills";
  - Use the bundled skills.
