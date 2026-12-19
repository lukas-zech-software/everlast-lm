---
title: When a green build hides architecture drift
summary: The audit found API-to-worker imports, deep exports and route-owned workflows. Each had survived the usual checks.
published: 2026-12-19
tags: [Architecture, Agentic development]
draft: true
evidence:
  - label: Original audit and chronology
    url: https://github.com/lukas-zech-software/everlast-lm/blob/d5bc9785e55e9995565949a79265734659ade679/LESSONS_LEARNED.md
  - label: Architecture review baseline
    url: https://github.com/lukas-zech-software/everlast-lm/blob/d5bc9785e55e9995565949a79265734659ade679/docs/architecture-refactoring-baseline.md
---

A notebook journey can succeed even when the code that delivers it belongs in the wrong place. That gap became visible in the November 2026 audit. The original implementation had functional tests and a green TypeScript build. The audit found 293 boundary records in that historical snapshot. Some imports pulled in another deployment application. Others reached past public exports. Several routes coordinated workflows that needed an identifiable owner.

## Where a change should break

A green check answers the question it was built to ask. TypeScript could see whether an import was valid. The architecture review asked whether the importer was allowed to depend on the target. For coding agents working from acceptance tests, the difference was easy to miss. Reusing an existing worker function could finish the journey while adding an API-to-worker edge.

The response was incremental. The dependency checker rejected new violations and matched existing debt against individual records. A feature plan had to identify module ownership and the evidence for it. The team could keep changing the product while making each remaining exception visible. The trade was maintenance of those records and a separate review of workflow behaviour. The v4.5 replacement retired the final cross-application records mentioned in the audit follow-up.

## What to check earlier

The project record calls for both dependency checks and review of orchestration. Before the next feature starts, give the coding agent a named owner for the workflow, a public interface to consume, and an example of a dependency that should fail. At review time, open the code that owns authorization, cancellation and writes. The import graph establishes direction. The implementation establishes order.
