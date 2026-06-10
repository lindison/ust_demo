# Testing Charter — Declaration

> **This is policy, not a suggestion.** It is ratified *before* the first line of
> application code. The companion [`05-testing-strategy.md`](05-testing-strategy.md)
> is the *how*; this charter is the *must*. Where they conflict, this wins.

## The declaration

**We do tests out of the gate. No test, no feature.**

1. **TDD is non-negotiable.** Red → green → refactor, in that order. A failing
   test exists before the implementation that satisfies it. This applies from
   commit #1 — the verification engine's R5/R6 matrix is written as **failing
   tests first**, then made to pass.
2. **Tests and code are written together.** Never "we'll add tests after." A PR
   without tests for new behavior is incomplete by definition and does not merge.
3. **Coverage is a floor, not a goal.** We do not chase a percentage. 80% with
   weak assertions is worse than 60% that actually catches regressions. The
   engine's assertion quality is proven by **mutation testing**, not line count.
4. **Test behavior, not implementation.** Tests assert observable outcomes
   (verdict, status code, rendered text). A test that breaks on a refactor was
   coupled to the wrong thing.
5. **The sad path is a feature.** Every unit under test has ≥ 1 failure case.
   Happy-path-only is documentation, not a test.

## Release-gate invariants (NOT SLOs — these have zero error budget)

Reclassified from the SLO table per the SRE review. These are pass/fail gates
enforced by tests on every build:

| Invariant | Gate |
|-----------|------|
| Every `NEEDS_REVIEW`/`FAIL` field has a non-empty `reason` | 100% — a missing reason is a release-blocking defect |
| Warning-check matrix (R5) is green on all labeled fixtures | 100% |
| The closed API error-code set is honored (no undocumented codes) | contract test |
| No secret, no PII in logs | test + scan |

## Required test types (the pyramid + the additions)

| Layer | Tool | Mandate |
|-------|------|---------|
| Unit | Vitest | Engine matchers; **boundary values** (thresholds at 0.95/0.80 ±ε, empty, null, whitespace, NFKC unicode, max-length, ABV 0/100/neg, proof 0) |
| Mutation | Stryker | Engine only — proves assertions catch regressions |
| Contract | schema/Pact-style | `{data,error,meta}` envelope + error codes don't drift between UI and API |
| **Adapter-conformance** | Vitest | **Shared battery every `OcrAdapter` (Tesseract, Textract) must pass — "works locally" must mean "works on AWS" (closes G1's blind spot)** |
| Integration | Vitest + **real Postgres** | API + DB; no mocked DB. Realistic mocks only at the OCR seam |
| E2E | Playwright | Critical journeys only + the three states + keyboard/axe |
| Load | k6/Locust | Personas, incl. the **Mixed-Peak (G4)** scenario; establishes the SLO baselines |
| SCA / SAST | CI | Dependency + static scan every build (supply chain, `[SR-3]`) |

## CI gates (fast feedback first)

```
unit + mutation (fast)  ─▶  contract + integration (real PG)  ─▶  e2e + axe  ─▶  perf (p95≤5s) + SCA
        must pass to merge  │                                                     gate before deploy
```

- Fast tests (unit) run first and gate the merge; slow tests (integration/e2e/load)
  run after.
- **Flaky tests are fixed immediately or quarantined with a ticket** — a flaky
  test erodes trust in the whole suite. No "re-run until green."

## Definition of Done

A feature is done when: failing test written first → implementation passes it →
sad path + boundaries covered → behavior (not implementation) asserted → it merges
green through every applicable gate above. Not before.
