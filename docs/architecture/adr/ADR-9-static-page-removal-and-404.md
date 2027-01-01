# ADR-9: Remove old pages from the static export with a branded 404 and no redirects

Status: proposed

## Context
The redesign deletes /skill, /framework, /resume and /portfolio (FR-36). The owner chose no redirects. The site is a static export on Netlify (BR-13), so any redirect would need a host rule. Old links and bookmarks will still be followed by some visitors.

## Options considered
### Option A: Delete the pages and serve one branded 404 page linking Home
- Pros: matches "no redirects"; no host rules; the 404 page keeps the brand and helps lost visitors; small and testable (NFR-21).
- Cons: old links lead to an error page; search engines drop the addresses over time.

### Option B: Delete the pages and rely on the host's default 404
- Pros: nothing to build.
- Cons: an unbranded dead end that shows the host's page.

### Option C: Redirect the four addresses to Home
- Pros: old links still land somewhere useful.
- Cons: contradicts the owner's answer; needs host redirect rules outside the repo's static export, and adds a configuration surface to maintain.

## Decision
Option A. Assumption, unverified until the preview deploy check in NFR-21: the static export emits a 404 page and the host serves it for missing paths with no rules. The four pages and data used only by them are deleted, and one not-found page (CMP-13) carries the brand and a link Home. No redirect or rewrite rules are added.

## Consequences
- Positive: no server rules; the export is simple to verify; consistent with the static-site rule.
- Negative or accepted trade-offs: broken bookmarks and links from elsewhere; the owner accepted this.

## Resource footprint
One small static page; no host memory, disk or CPU; fits the budget: yes.

## Related
Requirements: FR-36, FR-37, BR-13. NFRs: NFR-21, NFR-23. Supersedes: none.
