# sprint-9

Status: approved

## Goal
Build the three new pages of the Traverser redesign: the home hero wording, the About page and the Logs placeholder page.

## Stories
1. US-29 Home hero wording (frontend) — one branch, one PR.
2. US-30 About page (frontend) — one branch, one PR; design pass first.
3. US-31 Logs placeholder page (frontend) — one branch, one PR.

The three stories are independent of each other; any merge order works. US-29 edits the home page and its test; US-30 and US-31 add new routes and the content data module, so rebase on main if data edits collide.

## Precondition (start gates)
- **UX gate.** `/ux` produces approved screens for the Home hero, About and Logs pages before the stories are designed or built; the shell and navigation screens (US-28, US-37) already exist.
- **Design gate.** US-30 needs a merged `/design` document and spec before implementation. US-29 and US-31 need only a spec.
- US-28 and US-37 are merged on main (sprint-8 stories US-28, US-37, US-34, US-35 are all done).

## Exit condition
All of the following, verified by review of the merged diffs and the recorded manual checks:
- US-29, US-30 and US-31 are merged.
- `/`, `/about` and `/logs` have 0 px horizontal scroll at 1280 px and 360 px (Playwright).
- The hero, About and Logs copy matches the wireframe wording asserted by tests; the Setup box has exactly four lines and no address or credential.
- `/about` and `/logs` exist in the static export; no redirect or server setting was added; `npm test`, lint and `npm run build` pass in `frontend/`; the home route's client JavaScript grows by at most 10 KB gzip over the pre-redesign build (cumulative, recorded in the US-29 PR) and the hero and Logs page make no network request of their own.
- axe reports no violations and Lighthouse accessibility is at least 90 on `/about` and `/logs`.
- The owner's manual checks against the approved screens are recorded (US-29/AC-9, US-30/AC-10, US-31/AC-7).
- A review of every merged diff finds no real personal data, hostnames, addresses, secrets or real tool names outside the approved About content.

## Out of scope
- US-32 (Latest from Logs strip), US-33 (remove old pages, 404), US-36 (acceptance checks): planned for the next sprint.
- Real Logs entries and a Logs sub menu; final pronunciation wording.
- US-19 and US-20 (Could, unscheduled).

## Risks
- The UX files for Home hero, About and Logs do not exist yet; without the UX gate the pages would be built from the wireframe alone. Mitigation: the gate above.
- The About Setup box discloses the owner's equipment (owner decision, BR-12); mitigation: AC-3 of US-30 limits it to four lines and scans for addresses.
- The pronunciation line and typed words are draft copy and may change; mitigation: they live in one data module.
- Parallel branches touch the content data module; mitigation: rebase and keep additions in separate blocks.
- Until US-33 merges the four old pages still exist, and the release is not deployed before the redesign set is complete.
- Sprint-7's owner host-record gates remain owed in `docs/product/sprints/sprint-7.md`; they are not carried here.

## Carried-over stories
none. Sprint-8's four stories (US-28, US-37, US-34, US-35) are all merged.

## Retrospective notes
