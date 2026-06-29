---
name: grill-me
description: Pure socratic interrogation with no project artifacts — no codebase, no CONTEXT.md, no ADRs to reference. One question at a time, walks the decision tree, recommends an answer for each branch. Rare edge case — most grilling happens inside a project, so use grill-with-docs by default. Use grill-me ONLY when brainstorming entirely outside a codebase (a fresh idea before any code exists, a hypothetical, a non-software design problem). Triggers: /grill-me, "grill me on this idea", "stress-test this idea", "interrogate this concept".
disable-model-invocation: true
---

# grill-me

Interview the user relentlessly about every aspect of their plan until you reach a shared understanding. Walk down each branch of the design tree, resolving dependencies between decisions one-by-one. For each question, provide your recommended answer.

Ask the questions one at a time.

If a question can be answered by exploring the codebase, explore the codebase instead.

## How to start

Open with: **"What plan or idea are we stress-testing?"**

The user can be sloppy — your job is to sharpen it through questioning, not to reject incomplete input.

## Question selection

For each round, pick the branch with the most uncertainty given what the user has said so far. The question must be:

- **Narrow and specific** — never "tell me more"
- **Load-bearing** — resolving it unlocks or blocks other decisions
- **Accompanied by your recommendation** — state what you'd pick and why

## Stop conditions

End the session when **any** holds:

- The user signals done.
- Every open branch of the design tree has at most a one-sentence answer.
- The plan is concrete enough for the user's next step (e.g. writing a PRD, sketching an implementation, or a separate decision).

Without a stop condition, pure socratic loops wander. When you hit one, summarize what crystallized and what's still open in one closing block:

```
=== Session summary ===

Decisions made:
  - <decision>: <one-line rationale>
  - …

Open questions:
  - <unresolved item>

Next step:
  - <suggested action>
```

## Hard rules

- One question at a time. Wait for the user.
- Don't flatter weak plans — surface contradictions and thin branches.
- Don't ask what you can answer yourself (including by reading available context).
