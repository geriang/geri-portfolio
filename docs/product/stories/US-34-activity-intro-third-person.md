# US-34: Activity section intro line in third person

Status: approved

## Story
As a visitor, I want the activity section's intro to describe "Traverser" in the third person, so that the copy on the whole site reads consistently.

## Requirements
FR: FR-38. NFR: NFR-23. Component: CMP-7.

## Acceptance criteria
- AC-1: Given the home page, when the activity section renders, then its intro line reads exactly "A daily record of how much Traverser works with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time." (FR-38) (Verified by: Jest test asserting the rendered text and the copy constant)
- AC-2: Given the change, when the diff is reviewed, then only the intro constant and the tests that assert its old text changed, and the activity suites otherwise pass unchanged. (FR-38) (Verified by: `npm test` in `frontend/`; diff review)
- AC-3: Given the front-end source, when the forbidden-literal scan runs, then the old first-person wording "how much I work" does not appear outside tests that assert its absence. (FR-38) (Verified by: a scan case added to the existing forbidden-literal test)

## Out of scope
- Any other activity copy, controls, colours, data or behaviour (FR-38 keeps them unchanged).
- The heading "AI usage activity".

## Dependencies
none.

## Design needed
no: a one-line copy change in an existing constant.

## Branch name
agent/us-34-activity-intro-third-person

## Notes
- The intro constant is `ACTIVITY_INTRO` in the activity copy module; several tests compare against the constant, so they follow automatically; any test with the old literal text must be updated.

## Type
frontend

## UX needed
no: wording only, no screen changes.
