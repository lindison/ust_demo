# Service Level Indicators & Objectives

> Defined at architecture time, not bolted on after (persona rule). An **SLI** is
> the metric; an **SLO** is the target on it. Prototype SLOs are deliberately
> modest (P8) but measurable — they exist to prove the thing the prior vendor
> failed at: speed and trust.

## Source of truth

Every SLI below is computable from data we already designed in:
- the per-result `timings` JSONB (`ocrMs`, `matchMs`, `totalMs`) — [`../01-data-model.md`](../01-data-model.md)
- structured logs (`{ event, verdict, ocrMs, totalMs }`) — ABB-11
- `batch_items` derived progress
- a one-off moderated usability test for the human-factors SLIs (R3)

## SLI / SLO catalog

| # | SLI (what we measure) | SLO (prototype target) | Why this number | Requirement |
|---|------------------------|------------------------|-----------------|-------------|
| **SLO-1** | Single-verify end-to-end latency, p95 | **≤ 5.0s** | The adoption cliff. Sarah: "5 seconds or nobody uses it." | R2 |
| SLO-1b | Single-verify latency, p99 | ≤ 7.0s | Bounds the tail so outliers don't erode trust | R2 |
| **SLO-2** | OCR stage latency, p95 (`ocrMs`) | ≤ 2.5s | OCR is the dominant cost in the 5s budget | R2 |
| **SLO-3** | Verify success rate (non-5xx, non-timeout) | ≥ 99.0% | A flaky tool gets abandoned (prior vendor) | R2 |
| SLO-4 | OCR timeout rate (`504 OCR_TIMEOUT` / total) | < 1.0% | Hard-timeout fast-fail (RA-2) should be rare | R2 |
| **SLO-5** | Batch item completion rate (done+rejected / total) | ≥ 99.0% of items reach a terminal state | Isolated failures must not strand items (R4) | R4 |
| SLO-6 | Batch throughput: 300-item job wall-clock | ≤ 10 min (prototype) | Janet's pain is "one at a time"; 10 min beats hours | R4 |
| **SLO-7** | Verdict explainability: every `NEEDS_REVIEW`/`FAIL` has a non-empty `reason` | **100%** | Trust requires "why" (P2, Dave). A verdict without a reason is a bug. | R6 |
| SLO-8 | Warning-check correctness on the labeled fixture set | 100% on known cases | R5 is high-stakes; the test matrix must stay green | R5 |
| **SLO-9** | Data retention compliance: results purged within window | 100% | No durable PII beyond the window (R11) | R11 |
| SLO-10 | UI task success (unmoderated, target users) | ≥ 95% complete single-verify untrained | R3 is a hard requirement, not polish | R3 |
| SLO-11 | Accessibility: axe serious violations on core screens | 0 | WCAG 2.1 AA floor (R3) | R3 |

## Error budget & response

Prototype-appropriate (P8) — no paging, but the budget is explicit so we know
when we're off track.

| SLO | Error budget | If breached |
|-----|--------------|-------------|
| SLO-1 (latency p95 ≤ 5s) | 5% of requests may exceed | Investigate `timings` breakdown: OCR vs transfer vs match. Usual culprit: OCR (SLO-2) or pool contention (G4). |
| SLO-3 (success ≥ 99%) | 1% | Triage 5xx/timeout classes from logs |
| SLO-5 (batch ≥ 99%) | 1% items | Inspect `batch_items.error`; the reaper should have requeued crashes |
| SLO-7 (explainability 100%) | **0 — hard invariant** | Treat a missing `reason` as a release-blocking defect |

## Attribution (why the latency breakdown matters)

SLO-1 is a composite; we persist its components (`ocrMs`, `matchMs`, `totalMs`)
specifically so a p95 regression is *attributable* rather than mysterious:

```mermaid
graph LR
    T["totalMs (SLO-1)"] --> U["upload+preprocess"]
    T --> O["ocrMs (SLO-2) ← usual suspect"]
    T --> M["matchMs (<50ms)"]
    T --> R["serialize+render"]
```

If SLO-1 breaches but SLO-2 holds, the regression is transfer/render or
pool-contention (G4) — not OCR. That distinction is the difference between a
five-minute fix and a week of guessing.

## SRE review additions (2026-06-09): SLOs vs invariants, and the missing signals

Three corrections from the production-readiness review:

**1. SLOs are provisional until baselined.** Every target above is derived from a
stakeholder *statement* (Sarah's "5 seconds"), not a *measurement*. They are
**provisional** until load tests V2/V4 establish the baseline, then ratified.
Targets are not certified yet.

**2. The 100% "SLOs" are not SLOs — they are invariants.** A 100% target has a
zero error budget; that is a pass/fail **release gate**, not a budgeted objective.
SLO-7 (explainability), SLO-8 (warning-fixture correctness), and SLO-9 (retention)
are reclassified as invariants and enforced as gates in the
[`../TESTING-CHARTER.md`](../TESTING-CHARTER.md), not tracked with error budgets here.

**3. Two of the four golden signals were missing.** We measured latency and
errors but not saturation or traffic — and **saturation is exactly where Gap G4
lives**. Added:

| # | SLI | SLO (provisional) | Why |
|---|-----|-------------------|-----|
| SLO-12 | OCR concurrency utilization (in-use slots / cap) | < 80% sustained | Headroom for interactive verify; G4 early-warning |
| SLO-13 | DB connection-pool utilization | < 80% sustained | Batch must not exhaust the interactive pool (G4) |
| SLO-14 | Batch backlog age (oldest queued item) | < 2 min | Detects worker stall / starvation |
| SLO-15 | Traffic: verify req/s and batch items/s | (baseline) | Capacity planning input; no target until measured |

**Alerting & rollback (deploy-gates):** symptom-based alerts on SLO-1 breach and
SLO-4 (OCR timeout rate), each with a runbook stub; a synthetic canary on
`/api/verify` with a known fixture (alerts on latency **and** verdict drift);
rollback = redeploy previous ECS task definition, health-gated.

## Out of scope for prototype SLOs

Availability/uptime SLAs, durability targets, RTO/RPO, and multi-region — these
belong to the production hand-off to TTB IT (operating model,
[`02-business-architecture.md`](02-business-architecture.md)), not the prototype.
