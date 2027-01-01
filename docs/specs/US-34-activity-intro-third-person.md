# Spec: US-34 Activity section intro line in third person

Status: draft

## Goal
US-34: the activity section intro describes "Traverser" in the third person (FR-38, NFR-23, CMP-7).

## Design
none (story "Design needed: no": a one-line copy change in an existing constant).

## Scope
- Change the `ACTIVITY_INTRO` constant in `frontend/src/components/activity/activityCopy.ts` to: "A daily record of how much Traverser works with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time."
- Add a Jest assertion on the exact new text, and a scan case to the existing source-scan test asserting the old wording is absent.
- Update any test that contains the old literal text (none found at base 9a5dcc4: the other activity tests compare against the constant).

## Out of scope
- Any other activity copy, controls, colours, data or behaviour.
- The heading "AI usage activity".

## Acceptance criteria
- AC-1: Given the home page, when the activity section renders, then its intro line reads exactly "A daily record of how much Traverser works with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time." (FR-38) (Verified by: Jest test asserting the rendered text and the copy constant)
- AC-2: Given the change, when the diff is reviewed, then only the intro constant and the tests that assert its old text changed, and the activity suites otherwise pass unchanged. (FR-38) (Verified by: `npm test` in `frontend/`; diff review)
- AC-3: Given the front-end source, when the forbidden-literal scan runs, then the old first-person wording "how much I work" does not appear outside tests that assert its absence. (FR-38) (Verified by: a scan case added to the existing forbidden-literal test)

## Files likely touched
- `frontend/src/components/activity/activityCopy.ts` (constant)
- `frontend/src/components/activity/__tests__/ActivitySection.test.tsx` (exact-text assertion, next to the existing intro check near line 123)
- `frontend/src/components/activity/__tests__/tokenPurity.test.ts` (scan case; this is the existing source-scan suite, reusing its `listSourceFiles` helper that skips `__tests__`)

## Tasks
- [x] 1. Replace the text of `ACTIVITY_INTRO` in `activityCopy.ts` with the AC-1 string, changing nothing else in the file. Verify: `npm test -- ActivitySection ActivityFilters MeasureSplits activityCopy` in `frontend/` passes with no other edits to those suites. (AC-1, AC-2)
- [x] 2. In `ActivitySection.test.tsx`, add a test that the rendered intro `<p>` text and `ACTIVITY_INTRO` both equal the AC-1 literal verbatim. Verify: the test passes, and fails if the constant is reverted. (AC-1)
- [x] 3. Search the tests for the old literal (`grep -rn "how much I work" frontend/src`); update any hit that asserts the old text to the new text. Expected: no hits besides task 4's scan case. Verify: grep shows only the absence assertion. (AC-2, AC-3)
- [x] 4. In `tokenPurity.test.ts`, add a case that no source file listed by `listSourceFiles` (non-test `.ts/.tsx` under the activity directory) contains "how much I work"; if the scan is meant to cover all of `frontend/src`, apply the same walk to `frontend/src` excluding `__tests__`. Verify: the case passes now and fails when the old text is temporarily restored in `activityCopy.ts`. (AC-3)
- [x] 5. Run the full `npm test` and `npm run lint` in `frontend/`; review `git diff origin/main...HEAD` shows only the three files above. Verify: green, diff limited to those files. (AC-2)

## Test plan
- Jest (React Testing Library) rendered-text and constant assertion (AC-1).
- Source-scan Jest case for the old wording (AC-3).
- Full `frontend/` test suite plus diff review (AC-2).
- No mocks added; no UI criteria (UX needed: no).

## Assumptions
- No file named as a "forbidden-literal test" exists at base; `tokenPurity.test.ts` (the source-scan suite) is used as the existing scan. If the implementer finds a different one, use that.
- The old text appears only in `activityCopy.ts` at base (grep confirmed), so no test text updates are expected.
- Copy-purity tests in `activityCopy.test.ts` do not cover `ACTIVITY_INTRO`, so they are unaffected.

## Risks
- Low. A longer word ("Traverser" vs "I") could alter line wrapping in the intro; the layout is otherwise unchanged (NFR-23 unaffected by wording).

## Branch name
agent/us-34-activity-intro-third-person

## Progress log
- Tasks 1-4: constant changed; exact-text test added in ActivitySection.test.tsx; grep finds "how much I work" only in the scan case; scan case added in tokenPurity.test.ts (walks frontend/src excluding __tests__). Targeted suites: 5 suites, 133 tests pass. With the old text temporarily restored, 2 tests fail (exact-text and scan), then reverted.
- Task 5: `npm run lint` clean. Full `npm test`: 559 pass, 2 fail in ChatOverlay.test.tsx; the same 2 fail at base without my changes (pre-existing, unrelated). Diff is limited to the three files plus this spec.

### Acceptance criteria evidence
| Criterion | Status | Evidence |
|---|---|---|
| AC-1 | Met | New test in ActivitySection.test.tsx asserts rendered `<p>` text and constant equal the literal; passes, fails when reverted |
| AC-2 | Met | Diff limited to constant + two test files; activity suites pass unchanged. Full suite has 2 pre-existing ChatOverlay failures also failing at base |
| AC-3 | Met | Scan case in tokenPurity.test.ts passes; fails when old text restored |
