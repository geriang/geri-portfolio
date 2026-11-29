# ADR-4: Classify task types with owner-defined rules on source metadata

Status: accepted

## Context
Each usage record needs one task type from a fixed owner-defined list (FR-13), with an "Uncategorised" fallback (FR-14). The final list depends on what the source logs let the owner tell apart (BR-6). Prompt text must stay private (BR-1), and the owner chose "rules on metadata" in the interview.

## Options considered
### Option A: Rules over metadata fields, in a config file
- Pros: deterministic, private, fast, easy to test with fixtures; the list and rules can change without code changes.
- Cons: coarse; many records may fall under "Uncategorised" if the logs carry little metadata.

### Option B: Local model labels each prompt
- Pros: more accurate.
- Cons: reads prompt content, slower, heavier, and results can vary between runs, which weakens idempotency.

### Option C: Rules first, local model for the leftovers
- Pros: best coverage.
- Cons: most complex; carries Option B's privacy and repeatability issues for the leftover records.

## Decision
Option A. A versioned config file in the backend package holds the fixed task type list (initial candidates from BR-6) and an ordered list of rules. Each rule matches source metadata only (tool, project or workspace name, agent or mode name, slash command, session title keywords where the tool provides them) and assigns a task type. The first matching rule wins; no match gives "Uncategorised", which is always part of the list. The classification runs inside the importer, so prompt text is never needed. The API serves the configured list so the page does not hard-code it.

When the rules change, an import re-evaluates records inside the sliding window only. Re-classifying older history is an explicit one-off command run by the owner.

## Consequences
- Positive: private, repeatable, cheap.
- Negative or accepted trade-offs: classification quality is limited by the metadata; some tools may be mostly "Uncategorised"; changing rules does not silently rewrite old days.

## Related
Requirements: FR-9, FR-11, FR-13, FR-14, BR-1, BR-6. NFRs: NFR-5, NFR-10. Supersedes: none.
