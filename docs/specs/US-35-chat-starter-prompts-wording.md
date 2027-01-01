# Spec: US-35 Reword the chat starter prompts

Status: draft

## Goal
US-35: the chat starter prompts are written for the Traverser site and its topics (FR-42), with no change to the chat endpoint's behaviour.

## Design
none (story says "Design needed: no"; a wording change to an existing constant).

## Scope
- Replace the four strings in the `starterPrompts` constant in `backend/src/routes/chat.ts` (same count: 4).
- Add the `export` keyword to that constant (named export `starterPrompts`) so tests can read the list the route uses. This is allowed because the route's signature, default export, middleware and logic stay unchanged. Do not copy the list into the test.
- Add tests over the exported list (AC-1, AC-2) in `backend/tests/chat.test.ts`.
- Update the cached-response timing test to use the first entry of the exported list instead of the old text `'Explain the portfolio summary.'`.

## Out of scope
- Rewriting or re-scraping stored content (BR-14); the chat overlay, its styling and the system prompt wording.
- Any new endpoint, schema change, dependency, or frontend change.
- Any change to route logic, including `buildSystemPrompt` and `callLLM` (see Risks).

## Acceptance criteria
- AC-1: Given the chat starter prompts, when they are read, then there are the same number of prompts as before, and each refers to the Traverser site or to its topics (About, Logs, AI usage, open-source AI). (FR-42) (Verified by: Jest test on the starter prompt list the route uses (exported for the test if needed))
- AC-2: Given the starter prompts, when they are scanned case-insensitively, then none contains "resume", "portfolio", "technical skill", "framework", "Alex" or "Morgan". (FR-42, BR-9) (Verified by: a test over the same list)
- AC-3: Given the chat endpoint, when it is called as before, then the request and response shapes and the cached starter response are unchanged, and the existing chat tests (including the cached-response timing test) pass, apart from expectations that name the old prompt text. (NFR-24) (Verified by: `npm test` in `backend/`; diff review)
- AC-4: Given the diff, when it is reviewed, then no scraper, database, schema or deployment file changed, and the chat route changed only in the wording of the starter prompts (no route signature or logic change), so the stored content is untouched. (BR-14, NFR-24) (Verified by: `git diff --stat` in the pull request)

## Forbidden words (exact, from AC-2)
Matched case-insensitively as substrings against every prompt: `resume`, `portfolio`, `technical skill`, `framework`, `alex`, `morgan`.
The test must use these six literals (lower-cased) against `prompt.toLowerCase()`.

## Files likely touched
- `backend/src/routes/chat.ts` (wording of the four strings; `export` added to the constant only)
- `backend/tests/chat.test.ts` (new list tests; timing test uses the exported list)

No other file may change (AC-4).

## Tasks
- [x] 1. In `backend/src/routes/chat.ts`, replace the four strings with the draft copy below and change `const starterPrompts` to `export const starterPrompts`. Keep four entries, the order, the default export and all other lines untouched. Verify: `git diff backend/src/routes/chat.ts` shows only the four string lines and the `export` keyword. (AC-1, AC-2, AC-4)
  Draft copy (short; owner may refine later, wording must still pass the tests):
  1. `What is the Traverser site about?`
  2. `What can I find in the Traverser logs?`
  3. `How is AI used on the Traverser site?`
  4. `Which open-source AI topics does Traverser cover?`
- [x] 2. In `backend/tests/chat.test.ts`, import `{ starterPrompts }` alongside the default router import. Add a `describe('starter prompts')` block with: (a) length equals 4; (b) every prompt is a non-empty string matching `/traverser|about|logs|ai usage|open-source ai/i`; (c) no prompt, lower-cased, contains any of the six forbidden literals above. Verify: `npm test -- chat` in `backend/` passes; temporarily adding "portfolio" to a prompt makes (c) fail. (AC-1, AC-2)
- [x] 3. In the same file, change the cached-response timing test to `const starter = starterPrompts[0];`, leaving all timing assertions unchanged. Verify: `npm test -- chat` passes, including "caches starter prompt responses under 100ms". (AC-3)
- [x] 4. Run the full `npm test` and `npm run build` (or the project's type check) in `backend/`. Verify: all green; `git diff --stat origin/main...HEAD` lists only the two files above. (AC-3, AC-4)

## Test plan
- Jest + supertest, existing `backend/tests/chat.test.ts`; no mocks added.
- AC-1/AC-2: unit assertions on the exported list (the same array the route checks with `includes`).
- AC-3: existing tests run unchanged apart from the old prompt text; the timing test now uses the list's first entry.
- AC-4: reviewer inspects `git diff --stat` and the chat.ts diff.

## Assumptions
- The four draft prompts above are acceptable copy; the story notes the owner may refine them.
- A named export alongside the default export does not alter the route (no importer uses the constant elsewhere; a grep shows no other reference).
- "Same number as before" is 4 (current list length).

## Risks
- The mock `callLLM` in chat.ts returns a `projectList` tool result when the text contains `top three projects`. The old second prompt triggered that branch; the new prompts will not. This branch is mock-only logic, is not covered by any existing test, and AC-4 forbids logic changes, so it is left as is. Flagged for the owner; no action in this story.
- The cache is keyed by exact prompt text, so clients with the old wording simply get an uncached response; no persisted data is affected.
- The frontend may display these prompts from its own source; that is outside this story (no frontend change).

## Branch name
agent/us-35-chat-starter-prompts-wording

## Progress log

- Tasks 1-3: wording and export changed; list tests and timing test updated; `npx jest chat` green. Mutation check (adding "portfolio" to a prompt) made the forbidden-word test fail. Commit: see branch head.
- Task 4: `npm test` in backend: 904 passed, 1 failed (`importerEntrypoint` AC-5 activity test). It fails identically on unmodified main (checked with changes stashed), so it is unrelated and pre-existing. `npm run build` and `npm run lint` clean. Diff touches only chat.ts and chat.test.ts plus the spec.

### Acceptance criteria evidence
| Criterion | Status | Evidence |
|---|---|---|
| AC-1 | Met | `npx jest chat`: length 4 and topic-regex tests pass |
| AC-2 | Met | forbidden-word test passes; fails when "portfolio" is injected |
| AC-3 | Met | chat tests incl. timing test pass; full suite only has the pre-existing unrelated importerEntrypoint failure |
| AC-4 | Met | `git diff --stat`: chat.ts (4 strings + export) and chat.test.ts only |
