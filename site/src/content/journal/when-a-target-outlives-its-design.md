---
title: When a latency target outlives its design
summary: A target inherited from streaming became a budget for an entire verified answer after the publication path changed.
published: 2026-12-19
tags: [Performance, Specifications]
draft: true
evidence:
  - label: November KPI recalibration notes
    url: https://github.com/lukas-zech-software/everlast-lm/blob/d5bc9785e55e9995565949a79265734659ade679/LESSONS_LEARNED.md
  - label: D24 · Proportionate performance targets
    url: https://github.com/lukas-zech-software/everlast-lm/blob/d5bc9785e55e9995565949a79265734659ade679/docs/solution-architecture.md#d24--single-developer-hobby-project-scope--kpi-calibration-2026-11-12
---

The original latency target ended when the first token appeared. The project changed course to buffer factual answers until their citations could be checked. The stopwatch now covered retrieval, generation and verification before the first answer text. The number in the requirement stayed the same.

## The target changed without changing its number

The mismatch was easy to overlook in a document review. It became expensive when the gate needed large live runs to verify a budget written for a different architecture. The project record also describes a mind-map frame threshold below the interval of the 60 Hz display being measured. Both targets looked precise. Their measurement conditions told a different story.

D24 established a verification budget that fits a privately operated, single-developer project. The cost of the decision is a narrower performance claim. The project can verify the agreed user journeys and affordable samples without promising enterprise performance on hardware or workloads that it never measured.

## Review the finish line

When a design changes when the user receives useful output, review the target in that same change. Record what event starts and stops the timer, the workload, and the cost of collecting evidence. A latency figure belongs with the decision that gives it meaning.
