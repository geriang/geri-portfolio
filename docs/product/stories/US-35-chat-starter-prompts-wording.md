# US-35: Reword the chat starter prompts

Status: approved

## Story
As a visitor opening the chat, I want starter prompts written for the Traverser site and its topics, so that the suggestions match what the site is about.

## Requirements
FR: FR-42. BR: BR-9, BR-14. NFR: NFR-24.

## Acceptance criteria
- AC-1: Given the chat starter prompts, when they are read, then there are the same number of prompts as before, and each refers to the Traverser site or to its topics (About, Logs, AI usage, open-source AI). (FR-42) (Verified by: Jest test on the starter prompt list the route uses (exported for the test if needed))
- AC-2: Given the starter prompts, when they are scanned case-insensitively, then none contains "resume", "portfolio", "technical skill", "framework", "Alex" or "Morgan". (FR-42, BR-9) (Verified by: a test over the same list)
- AC-3: Given the chat endpoint, when it is called as before, then the request and response shapes and the cached starter response are unchanged, and the existing chat tests (including the cached-response timing test) pass, apart from expectations that name the old prompt text. (NFR-24) (Verified by: `npm test` in `backend/`; diff review)
- AC-4: Given the diff, when it is reviewed, then no scraper, database, schema or deployment file changed, and the chat route changed only in the wording of the starter prompts (no route signature or logic change), so the stored content is untouched. (BR-14, NFR-24) (Verified by: `git diff --stat` in the pull request)

## Out of scope
- Rewriting or re-scraping the stored content (BR-14).
- The chat overlay, its styling and the system prompt wording.
- Any new endpoint, schema change or dependency.

## Dependencies
none.

## Design needed
no: a wording change to an existing constant inside the chat route.

## Branch name
agent/us-35-chat-starter-prompts-wording

## Notes
- The starter prompts are a constant in the chat route; the cache serves them for fast responses, so the text is read once at start-up.
- The new prompts are draft copy the owner may refine; keep them short.

## Type
backend

## UX needed
no: no screen change.
