---
title: The trace that passed for the wrong reason
summary: The first Weaver live-check missed a deliberately incorrect attribute because the export filter had already done its job.
published: 2026-12-19
tags: [Observability, Verification]
draft: true
evidence:
  - label: The v4.5 journal record
    url: https://github.com/lukas-zech-software/everlast-lm/blob/d5bc9785e55e9995565949a79265734659ade679/LESSONS_LEARNED.md#a-privacy-filter-hid-the-signal-that-weaver-needed
  - label: Telemetry validation record
    url: https://github.com/lukas-zech-software/everlast-lm/blob/d5bc9785e55e9995565949a79265734659ade679/specs/021-observability-telemetry/validation.md
---

The notebook-open experiment began with a span attribute that was deliberately outside the registry. The static check rejected it. Weaver’s live-check passed. A convincing pair of results would have failed in both places until the experiment was removed.

## The test had moved downstream

The test SDK started with an empty environment. That kept the normal export allowlist in effect. By the time Weaver saw the trace, the attribute was gone. The test had verified the filter even though its intended subject was the emitted span.

The isolated test now lets Weaver inspect raw test spans and holds a separate filtered copy in memory. That required two observations in the harness. It also exposed library attributes that the application already meant to drop, so the registry could record why those exclusions exist.

## Make the fault visible

Lukas framed the review question in the project record as “Can the check see the fault we introduced?” A negative test should establish that the fault survives until it reaches the component under test. A privacy check asks a second question about what survives the export path. Keeping both assertions makes the passing result easier to interpret.
