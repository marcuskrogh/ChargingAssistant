# Workspace

Agreed agent workspace setup for this repository.

## Issue tracker

| Field | Value |
|-------|-------|
| Provider | jira |
| Mirror to markdown | true |
| Mirror path | docs/agents/ISSUES.md |

### Provider settings

#### jira
| Field | Value |
|-------|-------|
| Site | https://marcusknielsen.atlassian.net |
| Project key | SWD |
| Auth | Atlassian MCP (fallback: env JIRA_EMAIL + JIRA_API_TOKEN) |
| Override file | docs/agents/jira.md (optional) |

## Artifacts

| Artifact | Path |
|----------|------|
| Agents dir | docs/agents |
| Workspace | docs/agents/WORKSPACE.md |
| Continuity mirror | docs/agents/ISSUES.md |
| Roadmap | ROADMAP.md |
| Plan | PLAN.md |
| Bug | BUG.md |
| Iterate | ITERATE.md |
| Model | MODEL.md |
| Research | RESEARCH.md |

## Delivery

| Field | Value |
|-------|-------|
| Base branch | main |
| Branch pattern | `<key-lowercase>-<short-description>` |
| Open PR by default | true |
| Merge strategy | squash |
| Require `gh` for review/ship | true |
| One delivery PR per Task | true (define→ship closed-loop; reuse branch/PR on Next) |
| Shipping procedure | automatic |

## Pipeline

| Field | Value |
|-------|-------|
| Skills | explore → (research/model) → define → implement → review-fix → ship; **or** bug → implement → review-fix → ship; **or** ship → iterate → review-fix → ship (+ summarise; `/review` = one-shot). Continuation keywords: **next** = one persisted step; **ship** = finish remaining after define/bug/iterate-ready. |
| One-issue continuity | true |
| One delivery branch/PR per Task | true (ship may run remaining implement/review-fix then merges that PR after pre-merge continuity; no leftover ship PR) |
| Tracker backend | resolved via provider above (`skills/tracker` when installed) |

## Notes

- Do not invent a default workspace if `WORKSPACE.md` is missing — run `/setup`.
- Pipeline Story/Task issues live in Jira project SWD; markdown mirror is continuity only.
