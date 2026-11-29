# Requirements: AI Usage Activity Heatmap (portfolio frontend feature)

Status: approved

## Vision
The portfolio owner uses open-source AI models and several AI tools day to day, but visitors cannot see that work. The owner wants a public activity section, modelled on the GitHub contribution graph, that shows how much AI they use (tokens, prompts, models and kinds of task) as a heatmap of days. It shows visitors a steady, verifiable record of hands-on AI work without exposing what was asked. Source: user request in this session.

## Users and stakeholders
| Role | Description | Needs |
|---|---|---|
| Visitor | Anyone viewing the portfolio, no login (recruiter, peer, client) | See at a glance how actively and how the owner uses AI; explore a given day; trust the data is current |
| Site owner | Owns the portfolio and the AI tools whose usage is tracked | Usage recorded without manual effort; prompt content kept private; a fixed, meaningful set of task types |

## Scope
- A new activity section on the existing home page, directly below the hero (source: user answer, "in the homepage just below the hero").
- A GitHub-style heatmap of daily AI usage, with details per day, summary figures and filters.
- Usage measures: input tokens, output tokens, prompt count, model used and kind of task.
- Usage from the site owner only, drawn from several AI tools, brought in automatically once a day.
- Public viewing with no login.

## Out of scope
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

## Quality expectations (for the architect)
- The owner plans to host the backend and database locally, so the public page may sometimes be unable to reach fresh data (the user's constraint). The page should degrade gracefully and still load.
- The heatmap should work on phones as well as desktops, since the user asked for tap as well as hover.
- The heatmap should look and feel like GitHub's contribution graph and fit the existing site's look.
- The home page should not feel slower because of this section (stated as a general expectation; no figure given).
- Prompt content must never leave the owner's machine (privacy, linked to BR-1).
- The heatmap and its details should be usable without relying on colour alone (accessibility; assumption, not stated by the user).
- Importing from several different tools needs a consistent way to represent usage across them.

## Assumptions
- The owner uses open-source models, but any model may appear in the data (BR-5).
- The tools used all keep local logs or a database that contains dates, token counts, model names and enough context to infer a task type.
- A usage record's task type can be assigned by the owner's import process from source data, without reading prompt text on the public side.
- A twelve-month default view is appropriate (FR-20).
- There is one owner; no multi-user needs.
- No real personal data is needed in requirements, tests or demo data; generated data is used for any examples.

## Risks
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

## Open questions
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
