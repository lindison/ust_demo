# 05 — Testing Strategy

> Pass 3 of 4 (Tests) — written here after the engine spec because the engine is
> what we test hardest, but in implementation the **failing tests come first**:
> red, green, refactor. No test, no feature. Happy-path-only is documentation,
> not a test suite.

## Risk Assessment (QA review addition — strategy starts here)

Tests exist to mitigate specific risks. Effort is calibrated to risk, not spread
evenly. Priorities P0–P1 are the build's test focus.

| Risk | Likelihood | Impact | Test type | Priority |
|------|:----------:|:------:|-----------|:--------:|
| Warning check passes a non-compliant label (R5) | Med | High | Unit matrix + mutation | P0 |
| Fuzzy thresholds misfire → false mismatches kill trust (R6) | Med | High | Boundary/equivalence unit | P0 |
| Local OCR ≠ AWS OCR behavior (G1) | High | High | Adapter-conformance suite | P0 |
| Batch starves interactive verify (G4) | Med | High | Mixed-peak load test | P1 |
| API envelope / error-code drift | Med | Med | Contract tests | P1 |
| Image-handling exploit / bad input (S2) | Med | High | Fuzz + boundary | P1 |

## Test types added by QA review (2026-06-09)

- **Boundary / equivalence partitioning** (P0): similarity at *exactly* 0.95 and
  0.80 and ±epsilon; empty, null, whitespace-only; **NFKC unicode** (fancy quotes
  — the normalization's core job); max-length; ABV 0 / 100 / negative; proof 0.
  The thresholds are the product's tuning surface — they must be tested at the edge.
- **Adapter-conformance suite** (P0): one shared battery every `OcrAdapter`
  (Tesseract, Textract) must pass, so "works locally" means "works on AWS." This is
  the only thing that surfaces Gap G1 before deploy.
- **Mutation testing** (Stryker) on the engine (P0): the engine is pure and
  high-stakes; line coverage measures execution, not assertion quality. Mutation
  proves the R5/R6 assertions would catch a regression.
- **Contract tests** (P1): the `{data,error,meta}` envelope and the closed
  error-code set verified so UI and API can't drift.
- **SCA + SAST in CI** (P1): dependency + static scan every build (`[SR-3]`).

### Load test personas (replaces "hit the endpoint N times")

| Persona | Behavior | Scenario it drives |
|---------|----------|--------------------|
| Interactive Dave | one `/verify`, think time between | Ramp → SLO-1 baseline |
| Batch Janet | 300-item dump | Soak → SLO-5/6, backlog age |
| **Mixed Peak** | Dave + Janet **concurrently** | **The G4 test:** interactive p95 ≤ 5s *while* a batch runs |

Spike (N→10N→N, recovery < 30s) and stress (find the saturation point) round it
out. These runs establish the **provisional SLO baselines** the SRE review flagged.

## Pyramid

| Layer | Tool | What it covers | Weight |
|-------|------|----------------|--------|
| Unit | Vitest | Verification engine matchers (pure functions) | Heaviest |
| Integration | Vitest + real Postgres | API routes, DB, OCR adapter (mocked at the *adapter seam* only) | Medium |
| E2E | Playwright | The two user journeys, the three states | Light but real |

**DB tests hit a real Postgres** (testcontainer/local), never a mocked DB — a
mocked query can't catch a missing index or a broken migration.

## Engine unit tests — the matrix that matters

The three-tier verdict (R6) and the warning check (R5) get exhaustive,
table-driven tests. Every case asserts a *specific* verdict, not "didn't throw."

### Fuzzy matcher (R6) — must include the failure/ambiguous cases

| expected | found | OCR conf | → verdict | guards |
|----------|-------|----------|-----------|--------|
| `STONE'S THROW` | `Stone's Throw` | 0.99 | `PASS` | R6 canonical case |
| `Old Tom Distillery` | `Old Tom Distilery` | 0.99 | `NEEDS_REVIEW` | typo, not auto-fail |
| `Old Tom Distillery` | `Pirate's Cove` | 0.99 | `FAIL` | genuinely different |
| `Old Tom Distillery` | `Old Tom Distillery` | 0.45 | `NEEDS_REVIEW` | R7 low-conf downgrade |
| `Old Tom Distillery` | `null` | — | `FAIL` | not located |

### Government warning (R5) — the high-stakes table

| wording | typography | style data | → verdict |
|---------|-----------|------------|-----------|
| exact | UPPERCASE + bold | present | `PASS` |
| exact | `Government Warning` title case | present | `FAIL` (Jenny's catch) |
| exact | not bold | present | `FAIL` |
| exact | — | undetermined | `NEEDS_REVIEW` (never silent PASS) |
| reworded/abbreviated | anything | — | `FAIL` |
| absent | — | — | `FAIL` |

### ABV / numeric

- `45% Alc./Vol. (90 Proof)` parses to `{45, 90}` and PASSes vs app `45`.
- proof ≠ 2×abv → `NEEDS_REVIEW`.
- unparseable → `NEEDS_REVIEW`, no throw.

### Overall verdict

- any FAIL → FAIL; any REVIEW (no FAIL) → REVIEW; all PASS → PASS.
- warning FAIL cannot be masked by other PASSes.

## API integration tests

- `POST /api/verify`: valid → 200 with result; bad JSON → 400; oversize →
  413; OCR returns nothing → 422; OCR over budget → 504. **A FAIL verdict is
  asserted to return 200, not 4xx** (contract guard).
- `POST /api/batch`: count mismatch → 400; >300 → 400; valid → 202 + batchId.
- Retention sweeper deletes expired rows; `GET /api/results/:expired` → 404.

## E2E (Playwright)

- Single journey: upload fixture label → see field-by-field result within
  budget → expand a `NEEDS_REVIEW` row and see the reason + crop.
- Batch journey: upload a small batch → watch progress complete → FAIL items
  sort to top → open one.
- **Three-state coverage:** force an error (bad image fixture) and assert the
  error state + retry; assert empty state on an all-clear batch.
- Accessibility smoke: keyboard-only completion of the single journey; axe scan
  with zero serious violations (R3).

## Performance test (R2)

A load test on `POST /api/verify` with representative label images asserting
**p95 ≤ 5s** against the chosen OCR. This is a *gate*, not a nice-to-have — R2 is
the requirement the prior vendor failed. Tracks the latency breakdown from
`timings` so we know if a regression is OCR, transfer, or matching.

## Coverage rules (not coverage %)

- Every matcher has ≥ 1 PASS, ≥ 1 NEEDS_REVIEW, ≥ 1 FAIL case. Happy-path-only
  fails review.
- Mocks are realistic: the OCR mock returns the *shape* real Document
  Intelligence returns (confidence, polygon, style spans) — a mock that omits
  style would let the R5 typography path rot undetected.
- No test asserts on default/empty state to pass by coincidence.
- Tests assert observable behavior (verdict, status code, rendered text), never
  internal call counts.

## Fixtures

A small fixture set of label images (some clean, one title-case warning, one
glare/angle for R7, one with a brand-name variant for R6) lives in the repo.
Per the brief, AI-generated test labels are acceptable; we'll document their
provenance.
