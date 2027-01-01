# Requirements: AI Usage Activity Heatmap (portfolio frontend feature)

Status: approved

## Vision
The portfolio owner uses open-source AI models and several AI tools day to day, but visitors cannot see that work. The owner wants a public activity section, modelled on the GitHub contribution graph, that shows how much AI they use (tokens, prompts, models and kinds of task) as a heatmap of days. It shows visitors a steady, verifiable record of hands-on AI work without exposing what was asked. Source: user request in this session.

**Site redesign (added):** the owner now wants the site's look, layout and content changed from the current state to the state shown in `frontend/wireframes/site-wireframe.html` (baseline vs final). The site becomes a personal outlet called "Traverser" for thinking out loud about open-source AI, with Home, About and Logs pages, a red accent, and the four old inner pages removed. Source: user request and `frontend/wireframes/site-wireframe.html`.

## Users and stakeholders
| Role | Description | Needs |
|---|---|---|
| Visitor | Anyone viewing the portfolio, no login (recruiter, peer, client) | See at a glance how actively and how the owner uses AI; explore a given day; trust the data is current |
| Site owner | Owns the portfolio and the AI tools whose usage is tracked | Usage recorded without manual effort; prompt content kept private; a fixed, meaningful set of task types |

## Scope
- Site redesign (FR-23 to FR-41): new brand, accent colour, navigation, home hero wording, a "Latest from Logs" strip, new About page, placeholder Logs page, removal of four old pages, and a third-person activity intro (source: wireframe).
- A new activity section on the existing home page, directly below the hero (source: user answer, "in the homepage just below the hero").
- A GitHub-style heatmap of daily AI usage, with details per day, summary figures and filters.
- Usage measures: input tokens, output tokens, prompt count, model used and kind of task.
- Usage from the site owner only, drawn from several AI tools, brought in automatically once a day.
- Public viewing with no login.

## Out of scope
- Real log entries and a Logs sub menu: the Logs page and the "Latest from Logs" cards are placeholders in this release (user answer; the wireframe says the sub menu comes later).
- Redirects from the removed pages (user answer: remove with no redirects).
- Any change to the activity section other than its intro line, and any change to the chat button and overlay (wireframe "Do not change").
- New backend behaviour for the redesign: no new endpoints, data structures or services. Only the wording of the chat starter prompts changes on the backend (FR-42; user answer).
- Changing the backend's stored (scraped) content: the owner chose to keep it for now because it still describes the owner's experience and technical abilities (user answer).
- Visitors' own chat usage on the portfolio (user chose the site owner's usage only).
- Showing prompt text or any content of prompts or responses (user answer: counts and metadata only).
- Estimated cost figures (not selected by the user).
- Near-real-time updates (daily freshness accepted).
- Owner login, admin screens or manual data entry.
- Automatic classification of tasks by reading prompt content (user chose an owner-defined fixed list).
- Separate Activity page or navigation entry (user chose the home page only).

## Functional requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| FR-1 | The system shall show an AI usage activity section on the home page directly below the hero. | Must | User answer (placement) |
| FR-2 | The system shall display a heatmap with one cell per day, shaded by how much AI usage occurred that day. | Must | User request |
| FR-3 | The system shall show days with no recorded usage as visibly empty cells. | Must | Assumption (needed to read a GitHub-style heatmap) |
| FR-4 | The system shall let a visitor choose whether the heatmap shading reflects tokens or prompts. | Must | User answer (switch measure) |
| FR-5 | The system shall show, when a visitor hovers over or taps a day, that day's input tokens, output tokens, prompt count, models used and task types. | Must | User answer (hover/tap for details) |
| FR-6 | The system shall show total input tokens, total output tokens and total prompts for the period being viewed. | Must | User answers (measures, streaks and totals) |
| FR-7 | The system shall show the visitor's current streak and longest streak of days with activity. | Should | User answer (streaks and totals) |
| FR-8 | The system shall show how usage in the viewed period is split across the models used, identified by model name. | Must | User answers (model used; track all, show model name) |
| FR-9 | The system shall show how usage in the viewed period is split across task types. | Must | User answer (what kind of task) |
| FR-10 | The system shall let a visitor filter the heatmap and summary figures by a single model. | Should | User answer (filter by model or task type) |
| FR-11 | The system shall let a visitor filter the heatmap and summary figures by a single task type. | Should | User answer (filter by model or task type) |
| FR-12 | The system shall record each unit of AI usage with its date, input tokens, output tokens, model name and task type. | Must | User answers (measures) |
| FR-13 | The system shall assign each recorded usage to one task type from a fixed list defined by the site owner. | Must | User answer (owner-defined fixed list) |
| FR-14 | The system shall assign usage whose task type cannot be determined from the source data to an "Uncategorised" task type. | Should | Assumption (task types depend on what the source logs contain, per user) |
| FR-15 | The system shall combine usage from several AI tools in the same heatmap and totals. | Must | User answer (several tools from day one) |
| FR-16 | The system shall bring in new usage from the owner's AI tools automatically once a day, without manual steps by the owner. | Must | User answer (daily extraction by scheduled job) |
| FR-17 | The system shall not count the same usage twice when an import is repeated or overlaps a previous one. | Must | Assumption (daily imports can overlap) |
| FR-18 | The system shall show visitors the date the activity data was last updated. | Must | User answer (last known data with "last updated" date) |
| FR-19 | The system shall keep showing the last known activity data, with its last-updated date, when new data cannot be imported. | Must | User answer (last known data) |
| FR-20 | The system shall show the most recent twelve months of activity by default. | Should | Assumption (mirrors GitHub's default view) |
| FR-21 | The system shall let a visitor view an earlier period than the default. | Could | Assumption (user did not select range/year choice) |
| FR-22 | The system shall let a visitor see which AI tool each usage came from. | Could | Assumption (several tools tracked; not explicitly requested) |
| FR-23 | The system shall show the site name "Traverser" as the brand in the header and in the browser tab title on every page. | Must | Wireframe change 1 |
| FR-24 | The system shall show the footer text "Copyright <year> Traverser" on every page, where <year> is the current calendar year and updates by itself each year, without the words "Personal All Rights Reserved". | Must | Wireframe change 1; user answer (year updates automatically, not hard-coded) |
| FR-25 | The system shall use a red accent (#ff5c5c) in place of the green accent everywhere the accent is used, with dark text (#0a0a0a) on accent-filled elements; the activity section's colours already follow this red design and stay as they are. | Must | Wireframe change 2 |
| FR-26 | The system shall offer exactly three navigation entries, Home, About and Logs, at desktop and phone widths. | Must | Wireframe change 3; user priority answer |
| FR-27 | The system shall show on the home hero the name "Traverser", a pronunciation-and-definition line, the line "Traversing" followed by typed words cycling through domains, roles and environments, and the note "A personal outlet for thinking out loud about open-source AI." | Must | Wireframe change 4 |
| FR-28 | The system shall keep the existing LinkedIn and GitHub links in the hero and footer. | Must | Wireframe copy rules |
| FR-29 | The system shall show a "Latest from Logs" strip of three cards between the hero and the activity section on the home page, each with a date, title and one-line summary, and an "All logs" link to the Logs page. | Should | Wireframe change 5; user priority answer |
| FR-30 | The system shall fill the "Latest from Logs" cards with static placeholder entries, without requesting data from the backend. | Should | Wireframe change 5; user answer (placeholders now) |
| FR-31 | The system shall provide an About page at /about with the title "About", an intro line, and the sections "Why this site exists", "What Traverser is exploring" (four topics) and "How Traverser works", with the copy exactly as written in the wireframe. | Must | Wireframe change 6 |
| FR-32 | The system shall show on the About page a side column with a "Who's behind it" box (including the LinkedIn and GitHub links) and a "Setup" box listing machine, model serving, containers and coding tool as written in the wireframe. | Must | Wireframe change 6; owner decision in wireframe |
| FR-33 | The system shall show on the About page a "Latest" line linking to recent log entries and to all logs. | Could | Wireframe section 3 (placeholder entries) |
| FR-34 | The system shall keep the About side column visible while scrolling at desktop widths from 1024 px up, and place it below the essay on phones. | Should | Wireframe change 6 and section 4 |
| FR-35 | The system shall provide a Logs page at /logs with the title "Logs", an intro line, a breadcrumb (Home / Logs) and the placeholder text "Log entries to come". | Must | Wireframe change 7; user priority answer |
| FR-36 | The system shall no longer provide the Technical Skill, Framework, Resume and Portfolio pages, and shall not redirect from their former addresses. | Should | Wireframe change 8; user answers (remove, no redirects) |
| FR-37 | The system shall no longer show content that only the removed pages used. | Should | Wireframe change 8 |
| FR-38 | The system shall keep the AI usage activity section unchanged except that its intro line reads "A daily record of how much Traverser works with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time." | Must | Wireframe "Do not change" |
| FR-39 | The system shall keep the chat button, chat overlay and scroll-to-top control available on every page. | Must | Wireframe sections 1 and 5 ("Do not change") |
| FR-40 | The system shall present Home, About and Logs so that each matches the wireframe layout at 1280 px and at 360 px viewport widths. | Must | Wireframe "Done when"; user success answer |
| FR-41 | The system shall, on phones, collapse the navigation into a menu button that opens a list of Home, About and Logs with the current page highlighted. | Must | Wireframe sections 2 and 5 |
| FR-42 | The system shall show chat starter prompts worded for the Traverser site and its topics, without mentioning the removed pages or a person's name. | Should | User answer (reworded to fit Traverser and its topics) |
| FR-43 | The system shall show the browser tab title "Traverser" and the page description "A personal outlet for thinking out loud about open-source AI." on every page. | Must | User answers (follow new brand; use the hero note as description); FR-23 |

## Business rules and constraints
| ID | Rule or constraint | Source |
|---|---|---|
| BR-1 | The system shall never display or expose prompt text or response content; only counts, dates, model names, task types and tool names may be shown. | User answer (counts and metadata only) |
| BR-2 | The activity section is publicly viewable with no login. | User answer |
| BR-3 | Only the site owner's own usage is tracked. | User answer |
| BR-4 | Every day is assigned using one fixed time zone chosen by the owner, so all visitors see the same days. | User answer |
| BR-5 | Usage from any model is recorded and shown by model name; the feature does not exclude non-open-source models. | User answer |
| BR-6 | The task types are a fixed list owned by the site owner. The initial candidates are Coding/implementation, Debugging/fixing, Planning/design, Research/questions, Writing/documentation and Review/testing. The final list is limited to what the source logs let the owner tell apart. | User answers (candidate list; "depends on what is being logged") |
| BR-7 | The backend and database are to be hosted locally by the owner, and usage is exported from the owner's tools by a daily scheduled task run by an agent. This is the owner's stated plan; the architect decides how. | User answer |
| BR-8 | Data up to one day old is acceptable. | User answer |
| BR-9 | The site owner's real name must not appear anywhere on the site; the name shown is "Traverser". The current name "Alex Morgan" is a sample name, not the owner's real name. | Wireframe copy rules; user answer (sample name is not the real name) |
| BR-10 | Site copy about the owner is written in the third person or neutrally. | Wireframe copy rules |
| BR-11 | Text in square brackets in the wireframe is neutral placeholder copy; all other wireframe text is final and used as written. | Wireframe brief |
| BR-12 | The owner has chosen to publish the Setup box and the statement that the site is built through an agentic coding workflow on the About page, and has waived the repository rule against naming tools for this content. | Wireframe "Owner decision" |
| BR-13 | The redesign changes the presentation only; the site remains a static site with no server-side redirects. | Wireframe brief |
| BR-14 | The chat keeps answering from the existing stored content about the owner's experience and technical abilities; that content is not rewritten for the redesign. | User answer |

## Quality expectations (for the architect)
- Redesign: the existing tests and lint checks continue to pass (wireframe "Done when").
- Redesign: no green accent remains; status colours such as success are unaffected (wireframe).
- Redesign: pages should look correct at desktop and phone widths, with no horizontal scrolling on phones (wireframe; user success answer).
- Redesign: the pull request for this work states its backend impact, expected to be none (wireframe).
- Redesign: text on the red accent should stay readable (assumption, accessibility).
- The owner plans to host the backend and database locally, so the public page may sometimes be unable to reach fresh data (the user's constraint). The page should degrade gracefully and still load.
- The heatmap should work on phones as well as desktops, since the user asked for tap as well as hover.
- The heatmap should look and feel like GitHub's contribution graph and fit the existing site's look.
- The home page should not feel slower because of this section (stated as a general expectation; no figure given).
- Prompt content must never leave the owner's machine (privacy, linked to BR-1).
- The heatmap and its details should be usable without relying on colour alone (accessibility; assumption, not stated by the user).
- Importing from several different tools needs a consistent way to represent usage across them.

## Assumptions
- The redesign wireframe (`frontend/wireframes/site-wireframe.html`) is the agreed final design; where it conflicts with this file for the redesign, the wireframe wins (assumption).
- Existing tests affected by the rebrand are updated as part of this work (from the wireframe brief).
- The pronunciation/definition line and the typed words (domains, roles, environments) are as written in the wireframe (from the wireframe).
- The owner uses open-source models, but any model may appear in the data (BR-5).
- The tools used all keep local logs or a database that contains dates, token counts, model names and enough context to infer a task type.
- A usage record's task type can be assigned by the owner's import process from source data, without reading prompt text on the public side.
- A twelve-month default view is appropriate (FR-20).
- There is one owner; no multi-user needs.
- No real personal data is needed in requirements, tests or demo data; generated data is used for any examples.

## Risks
- Redesign: removed pages (Skill, Framework, Resume, Portfolio) will show as not found for anyone with old links or bookmarks, since there are no redirects (accepted by the owner).
- Redesign: placeholder Logs content may look unfinished to visitors until real entries exist.
- Redesign: publishing Setup details on the About page discloses the owner's equipment; this is an owner decision (BR-12).
- Redesign: the new brand and copy could leave remnants of the old name or green accent in places the wireframe does not show (for example page metadata).
- The owner's machine hosts the data, so downtime means stale data and visitors seeing an old last-updated date (mitigated by FR-18 and FR-19).
- Source tools may log tokens, models or task context differently or incompletely, so some figures may be missing or approximate, and many days may fall under "Uncategorised".
- Source logs may contain prompt text; extraction must make sure it is never stored or published (BR-1).
- Public exposure of a locally hosted service could carry security risks; the architect should consider this.
- The owner's answer on which task types are feasible is not final (BR-6), so the category list may change after the logs are inspected.
- A heatmap with sparse early data may look empty and underwhelming until usage builds up.

## Glossary
| Term | Meaning |
|---|---|
| Activity | AI usage by the site owner: prompts sent to models, with their tokens, model and task type |
| Heatmap | Calendar grid of days, each cell shaded by how much activity occurred |
| Token | Unit of text a model reads (input) or writes (output); the measure of AI usage here |
| Prompt | One request the owner sends to a model; counted, never shown |
| Task type | The kind of work a prompt was used for, from the owner's fixed list |
| Streak | Number of consecutive days with at least some activity |
| Model | The AI model that handled a prompt, identified by name |
| AI tool | An application the owner uses to work with models, such as a coding assistant |
| Last updated | The date and time of the most recent successful import of usage data |
| Traverser | The new site name and brand; "one who travels across or through something" |
| Logs | The new section of the site for notes, experiments and findings; a placeholder for now |
| Wireframe | `frontend/wireframes/site-wireframe.html`, which compares the baseline (current) and final (new) site |
| Accent | The highlight colour used for active items, underlines and buttons |

## Open questions
- Redesign: the pronunciation line and typed words in the wireframe are draft copy and not final; they ship as drafts for now (owner answer). Final wording to be supplied later.
- Redesign: when will real log entries and the Logs sub menu be built, and should they be a separate requirements update?
- Closed: the chat starter prompts are reworded (FR-42), page metadata follows the new brand (FR-43) and the stored content is kept (BR-14). Decided by the owner in the interview.
- Which AI tools will be tracked first, and which of them record token counts, model names and task context? (decides the final task type list, BR-6)
- Which time zone is the owner's fixed time zone (BR-4)?
- Should the section have a heading and intro text, and what should it say? (not asked)
- Should visitors be able to view past periods or years (FR-21), and should the tool name be visible (FR-22)? Both are currently Could.
- What should visitors see before any data exists?
- Should data from before the first import be backfilled from the tools' history?

## Change log
| Change | Reason |
|---|---|
| Initial version | Created from the user's request and four interview rounds |
| Added FR-23 to FR-41, BR-9 to BR-13, redesign scope, risks, assumptions and open questions; Status set back to draft | New business requirement: redesign the frontend to the state in the wireframe (user request and interview, one round) |
| FR-24 year now updates automatically; FR-25 notes the activity section already follows the red design; BR-9 clarifies "Alex Morgan" is a sample name; open questions adjusted; Status set back to draft | User decisions after review of the redesign requirements |
| Added FR-42 (chat starter prompts) and FR-43 (tab title and description), BR-14 (stored content kept); narrowed the out-of-scope backend line; closed the open question; pronunciation and typed words recorded as draft; Status set back to draft | Owner's decisions on brand consistency, after the architecture flagged the gap |
