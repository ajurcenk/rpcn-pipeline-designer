---
id: 87
type: story
title: "A design note's component question is answered by rpcn-explain"
parent: none
covers: []
after: [86]
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# A design note's component question is answered by rpcn-explain

## Description

rpcn-design writes a component behaviour it cannot settle as a decision ending in "(ask rpcn-explain)". A `[blocking]` one keeps the note `draft`, and `/build` is blocked until it is answered. When this is done, the note card's decision offers **Ask rpcn-explain**, which runs story 86's `/ask` with that exact question. The answer turn offers **Use as the answer**, which puts the answer in the composer for rpcn-design, so the note can become `ready`.

## Acceptance Criteria

1. **The decision offers the ask**
   **Given** a design note card whose decision ends in "(ask rpcn-explain)", blocking or not
   **When** the card is shown
   **Then** the decision shows its question without the suffix, and offers **Ask rpcn-explain** beside Answer… or Change…
   **And** a decision without the suffix shows no such action
2. **One click runs rpcn-explain**
   **Given** that decision
   **When** the user clicks **Ask rpcn-explain**
   **Then** an `/ask` run starts with the decision's exact question, unmasked on the host side, and appears as its turn, as story 86's `/ask` does
3. **The answer goes back only when the user confirms it**
   **Given** that rpcn-explain turn's answer
   **When** the user clicks **Use as the answer**
   **Then** the composer holds `/design <the question> — <the answer>`, cut to fit the request limit with a note that it was cut, for the user to edit and send
   **And** nothing changes in the note until the user sends it
4. **An unsettled answer is said so**
   **Given** an answer whose claim for the question is `[not known]`
   **When** **Use as the answer** is offered
   **Then** the turn says the question is not settled, so sending it may leave the note `draft`

## Boundaries

- Must not change: Answer… and Change… on the note card; `/ask` typed by hand; the note and its other decisions; rpcn-design and rpcn-explain themselves.

## References

- story 86 — _bmad-output/backlog/story-the-assistant-answers-component-questions-with-rpcn-explain.md (`/ask`)
- the decision format — rpcn-skills `skills/rpcn-design/references/questions.md` (component questions) and `rerun.md` ("An rpcn-explain answer"), at the bundled pin

## Notes

- Decision (the user, 2026-12-24): split from story 86 (its former criterion 3).
- Decision (the user, 2026-12-24): the ask runs on its own with one click. The answer goes back to rpcn-design only when the user confirms it with **Use as the answer**, which fills the composer with `/design <the question> — <the answer>`; nothing changes in the note until then.
- Open question: whether sending the `/design … — …` answer in a resumed design session raises "Update it / Leave it"; check while building.
- A request is at most 8,000 characters and a reply up to 20,000, so the answer is cut to fit (criterion 3).
- Open question (story 86 review): "unmasked on the host side" — the decision text the webview shows is masked (secrets and the home folder); the ask must use the note's own text, read on the host.
- Open question (story 86 review): what the cut keeps — the question whole and the answer cut, with a line saying it was cut; and the line's words.
- Open question (story 86 review): with a skills copy that lacks rpcn-explain, is **Ask rpcn-explain** hidden, or shown with story 86's "rpcn-explain is not in this skills copy"? And a click while a run is going: off, as the other chips are?
- Story 86 (review, 2026-12-24): each `/ask` is a fresh session; the hand-off's `/ask` run is one too.
