---
id: 66
type: bug
title: "The hover on a pipeline's `input:` and `output:` keys shows rows of `||` bars instead of their description"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
severity: P2
estimate: ""
---

# The hover on a pipeline's `input:` and `output:` keys shows rows of `||` bars instead of their description

## Description

Hovering the top-level `input:` or `output:` key of a Redpanda Connect pipeline shows a hover box filled with rows of `||` (which look like white bars) instead of "An input to source messages from." and its output equivalent. Child keys (`stdin:`, `url:`) show their docs correctly. It was found during 8.15's manual check on 2026-12-02 (a screenshot is in that session), but it is older than 8.15: the schema code involved (`src/core/schema.ts`) is unchanged since HEAD `dc27491`. When this bug is fixed, the `input:` and `output:` hovers show their own description, and the component and field completions under them are unchanged.

## Reproduction

1. Open any pipeline YAML (for example `test/fixtures/design-links/orders.yaml`) with Red Hat YAML 2.0.0 and the extension's schema for Redpanda Connect 4.112.0.
2. Hover the `input` key at the top level.
3. Actual: `vscode.executeHoverProvider` returns one hover, from Red Hat YAML, of 951 characters made only of `#`, spaces, `|`, `&emsp;` and newlines. That is a `####` heading of 79 `||` joined by `&emsp;`, then a paragraph of 79 `||`. On `output:`, 1011 characters, the same shape.
4. Expected: "An input to source messages from." (the property's `markdownDescription`).

## Cause

Diagnosed on 2026-12-02 with a temporary integration test (since removed).

- **Where it happens:** Red Hat YAML's `getHover` (`.vscode-test/extensions/redhat.vscode-yaml-2.0.0/dist/languageserver.js`) has a special case for a schema with `anyOf`. When every `anyOf` branch matches the hovered node, it drops the property's own `markdownDescription`, and joins every branch's `title` and `markdownDescription`/`description` with `" || "`.
- **Why every branch matches:** the extension's transformed schema (`transformSchema`, `src/core/schema.ts`, `TRANSFORM_VERSION = 6`) gives `definitions.input.allOf[0].anyOf` 81 branches (86 for outputs) of the form `{type, properties: {<component>: …}}`, with no `title`, no `description` and no `required`. `dropRequired` strips every `required`. So every branch matches any object, and the joins yield only the separators. Red Hat's `toMarkdown` turns each 2-space run into `&emsp;`.
- **The extension's own hover providers** (Bloblang, `EnvHoverProvider`) contribute nothing on these lines.

## Fix options (tested on a hand-made schema in the cache, not applied)

1. **`required: [<component>]` on each branch,** after `dropRequired`, with `TRANSFORM_VERSION` bumped. This fixes the hover, but:
   - component-name completion under `input:` returns 169 items instead of 88;
   - field completion inside a component lists each field twice;
   - an empty `file:` gets a new warning, `Incorrect type. Expected "object"`.

   Those must be dealt with before it ships.
2. **`oneOf` instead of `anyOf`:** this also fixes the hover, but loses the extension's own required-fields completion item (story 2.17, which follows `allOf`/`anyOf`).
3. **Change the component layout** so Red Hat no longer sees every branch matching. It is larger, because `src/core/catalogue.ts` and `src/core/schemaFields.ts` read the `allOf[0].anyOf` layout.

## Acceptance Criteria

1. **The hover shows the description**
   **Given** a pipeline with `input:` and `output:` at the top level
   **When** the user hovers either key
   **Then** the hover shows the property's description, with no `||` rows
2. **Completion and diagnostics are unchanged**
   **Given** the schema completion and lint suites (`10-schema`, `20-*gap*`, `50-lint`), and story 2.17's required-fields item
   **When** they run on the fix
   **Then** they pass with no duplicate completion items and no new warnings
3. **An integration test pins it**
   **Given** the fix
   **When** a test runs `vscode.executeHoverProvider` on `input:` and `output:`
   **Then** it asserts the description text, and that there are no `||` rows
