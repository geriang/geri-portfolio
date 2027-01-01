# ADR-8: Logs content source (placeholders now, file-based entries later)

Status: proposed

## Context
The redesign adds a Logs page and a "Latest from Logs" strip of three cards. Both are static placeholders in this release and must not request data from the backend (FR-29, FR-30, FR-35). The owner's later goal is that an agent can add, edit and remove entries without a UI. The public backend is reachable only through a tunnel that forwards `/activity` alone (ADR-2), and it runs on the owner's machine, so it can be down. The site is a static export (BR-13).

## Options considered
### Option A: Static data in the front end now; Markdown files in the repository later
- Pros: no backend, tunnel or deployment change; works on the static host; an agent can manage entries with plain file edits and a pull request, with full history and review; the Logs pages stay available when the owner's machine is off; no new public exposure.
- Cons: publishing an entry needs a build and deploy; no live editing; a build step to read the files is needed later.

### Option B: Entries stored in the backend database and served by the API
- Pros: an agent can change entries through an API without a deploy; entries appear at once.
- Cons: needs a new public route through the tunnel and a write path for the agent, which widens the exposure that NFR-6 keeps narrow; the Logs page becomes unavailable when the owner's machine is down; the content page would depend on the owner's machine for availability.

### Option C: Hosted headless content service
- Pros: agent-friendly API and no build for content.
- Cons: a new third-party dependency, account and secret; cost and lock-in; more moving parts for a team of one.

## Decision
Option A. This release keeps the placeholder entries as static data in the front end (CMP-12) with no network request. When real entries are built, they are Markdown files in the repository read at build time, so an agent manages them through file edits and pull requests. The choice for the later release is recommended, not final: the later story confirms it, and a backend option is weighed again only if live publishing without a deploy becomes a requirement.

## Consequences
- Positive: no new runtime resource, no new exposure, no new failure mode on the owner's machine; the placeholder shape already matches what the later feature needs (date, title, summary).
- Negative or accepted trade-offs: new entries go live only after a build and deploy; the agent needs repository write access through a pull request, which the owner reviews; the later story must add a build-time reader and decide the entry format.

## Resource footprint
Now (estimate: three short entries of text, a few KB; verify with the build size report): within NFR-18's 10 KB budget; no host memory, disk or CPU. Later (Option A): build time grows with entry count, estimate small; fits the budget: yes.

## Related
Requirements: FR-29, FR-30, FR-33, FR-35, BR-11, BR-13. NFRs: NFR-18, NFR-21, NFR-24. Supersedes: none.
