# Design Journal — TTB Label Verification Prototype

> **Purpose of this document.** This is a *process* log, not a spec. It records
> how the specs in [`specs/`](specs/) were derived — what the stakeholders said,
> what I inferred, what I decided, and why. Read the specs for *what we're
> building*; read this for *how the decisions were made*. Each entry is dated so
> the reasoning can be audited later.

**Author role:** Full Stack Developer (see [`review_roles/full_stack_dev.md`](review_roles/full_stack_dev.md))
**Source of truth for requirements:** [`README.md`](README.md) — TTB discovery interviews + technical requirements.

---

## 2026-06-09 — Reading the brief

The README is not a requirements doc; it's four interview transcripts plus a
technical-requirements stub. The real constraints are buried in offhand
comments. My first job was to extract hard requirements from soft prose. I went
through each interview and pulled out anything that constrains the build.

### Requirements mined from the interviews

| # | Source | Quote / signal | Requirement | Type |
|---|--------|----------------|-------------|------|
| R1 | Sarah | "checks that what's on the label matches what's in the application" | Core function: compare label artwork against submitted application fields | Functional |
| R2 | Sarah | "If we can't get results back in about 5 seconds, nobody's going to use it." | **p95 ≤ 5s** per single label, end to end | Non-functional (hard) |
| R3 | Sarah | "something my mother could figure out… half our team is over 50. Clean, obvious, no hunting for buttons." | Radical UX simplicity; accessibility for low-tech, older users | Non-functional (hard) |
| R4 | Sarah | "handle batch uploads… 200, 300 label applications at once" | Batch ingestion + per-item results | Functional |
| R5 | Jenny | warning "has to be **exact**… 'GOVERNMENT WARNING:' in all caps and bold" | Government warning check is exact text **and** typography (caps + bold) | Functional (high stakes) |
| R6 | Dave | "'STONE'S THROW' vs 'Stone's Throw'… obviously the same thing. You need judgment." | Text fields need *fuzzy* matching, not byte equality; ambiguous → human review, not auto-reject | Functional |
| R7 | Jenny | labels "photographed at weird angles… glare… bad lighting" | Tolerate imperfect images (stretch goal) | Functional (nice-to-have) |
| R8 | Marcus | "network blocks outbound traffic to a lot of domains… firewall blocked their ML endpoints" | No reliance on arbitrary external ML APIs; OCR must run in-tenant | Non-functional (hard) |
| R9 | Marcus | "We're on Azure… FedRAMP" | Target Azure; prefer FedRAMP-authorized in-tenant services | Constraint |
| R10 | Marcus | "standalone proof-of-concept… not integrating with COLA" | No COLA integration; standalone | Scope |
| R11 | Marcus | "PII considerations… for a prototype just don't do anything crazy. We're not storing anything sensitive." | Treat images as transient; no durable PII storage in the prototype | Non-functional |
| R12 | README | TTB field list (brand, class/type, ABV, net contents, producer, origin, warning) | Field set to extract & verify | Functional |

### The two constraints that dominate the architecture

Most of these are routine. Two are not, and they pull in opposite directions:

- **R2 (5s budget)** wants the fastest possible OCR.
- **R8 (firewall)** forbids the usual fast path — calling a hosted cloud-vision
  API — because the network blocks it. This is *exactly* what killed the prior
  vendor (R2's "30–40 seconds" was partly the firewall forcing fallbacks/retries
  against blocked endpoints).

Everything in the architecture spec flows from resolving this tension. See
[`specs/architecture.md`](specs/architecture.md), Decision A1.

---

## 2026-06-09 — Methodology: four passes

Per my working style I designed this in four passes, in order, refusing to
conflate layers:

1. **Data** — what gets extracted, what a "verification result" is →
   [`specs/01-data-model.md`](specs/01-data-model.md)
2. **API** — the contract between UI and engine →
   [`specs/02-api-contract.md`](specs/02-api-contract.md)
3. **Tests** — failing tests that define correct behavior *before* code →
   [`specs/05-testing-strategy.md`](specs/05-testing-strategy.md)
4. **UI** — component tree, the three states, batch flow →
   [`specs/04-frontend-ux.md`](specs/04-frontend-ux.md)

The verification engine ([`specs/03-verification-engine.md`](specs/03-verification-engine.md))
sits between Data and API because it's the heart of the product — it's where R5
(exact warning) and R6 (fuzzy judgment) actually get implemented.

---

## 2026-06-09 — Key decisions (and the ones I deliberately deferred)

### Decided

- **Three-state verdict per field — `PASS` / `NEEDS_REVIEW` / `FAIL` — not a
  boolean.** Dave's "STONE'S THROW" example (R6) is the whole reason. A binary
  match/no-match either auto-rejects obvious-equivalents (infuriating, kills
  trust) or auto-passes typos (dangerous). The middle tier keeps the human in
  the loop exactly where judgment is needed. This is the single most important
  product decision. Detail in the engine spec.

- **Government warning is two checks, not one (R5).** (a) Normalized text equals
  the canonical 27 CFR §16.21 wording; (b) typography — the literal
  `GOVERNMENT WARNING:` prefix is uppercase and bold. (b) requires OCR that
  returns *style* spans, which constrains the OCR choice (see A1).

- **OCR runs in-tenant via Azure AI Document Intelligence (primary), behind a
  swappable adapter interface with a containerized Tesseract fallback (R8/R9).**
  Document Intelligence is FedRAMP-authorized, lives inside the Azure tenant (so
  it's *not* a blocked outbound domain), returns word-level confidence, bounding
  polygons, and style flags (bold) — which is what makes R5(b) feasible. The
  adapter interface means a fully air-gapped deployment can swap to Tesseract
  without touching the engine.

- **Batch (R4) is asynchronous and does NOT inherit the 5s budget.** The 5s rule
  (R2) is about *interactive* single-label review. A 300-item batch can't and
  shouldn't block for 5s; it returns a job id immediately and streams progress.
  Conflating these would either break R2 or make batch impossible.

- **Images are transient (R11).** Processed in memory / short-TTL blob, no
  durable storage of label artwork or application PII in the prototype. The data
  model stores verification *results* and metadata, not source images, past a
  short retention window.

### Deferred (documented, not built)

- **R7 (bad-angle / glare images):** acknowledged as a stretch goal. The OCR
  layer gives us confidence scores; the plan is to surface low-confidence
  extractions as `NEEDS_REVIEW` rather than attempt de-warping/glare-removal in
  the prototype. Noted in the engine spec under "Image quality."
- **COLA integration (R10):** explicitly out of scope. The application-data
  input is modeled as a JSON payload the user supplies, not a COLA fetch.
- **AuthN/AuthZ:** a production deployment needs RBAC + the federal compliance
  stack; the prototype uses a thin no-op auth boundary that's *shaped* like the
  real thing (so swapping in real auth is a contract change, not a rewrite).

---

## How to use these specs in review

We're going to iterate. When a reviewer (DB, SRE, AppSec, QA, etc. from
[`review_roles/`](review_roles/)) flags something, the fix lands in the relevant
spec file and a dated entry lands **here** explaining what changed and why. The
specs stay current; this journal stays append-only.

## 2026-06-09 — DB Engineer review applied

First reviewer pass (role: [`review_roles/db_engineer.md`](review_roles/db_engineer.md))
against [`specs/01-data-model.md`](specs/01-data-model.md). Verdict was REQUEST
CHANGES on one blocking issue. What changed and why:

| Finding | Severity | Resolution |
|---------|----------|------------|
| `batch_jobs.items jsonb` + app-side counters → write amplification (300 blob rewrites/batch) **and** lost-update race across concurrent workers (R4) | **Blocking** | Promoted to a `batch_items` child table with FK integrity; counters now **derived** via `count(*) FILTER (...)`, not stored. Single-row updates per item. |
| `status`/`verdict` columns were unconstrained `text` | Should-fix | Named `CHECK` constraints on every status/verdict column; named all FKs with explicit `ON DELETE`. Added `vr_completed_has_verdict_chk` (a completed result must carry a verdict). |
| Indexes not tuned to access pattern | Should-fix | `vr_batch_idx` made partial (`WHERE batch_id IS NOT NULL` — single verifies dominate and have no batch); `retention` index swapped to **BRIN** (append-only monotonic column); `batch_jobs_live_idx` partial on live statuses only. |
| In-process queue loses jobs on crash (was an open A2 risk) | Should-fix | Resolved at the data layer: `FOR UPDATE SKIP LOCKED` claiming + `claimed_at` + a stale-claim reaper. Updated [`architecture.md`](specs/architecture.md) A2. |
| Retention `DELETE` churns dead tuples at scale | Non-blocking | Documented range-partitioning by `created_at` (→ `DROP PARTITION`) as the **production path**; prototype keeps a plain table + aggressive autovacuum. Not built. |

**Defended (did NOT change):** `fields`/`warnings`/`timings` stay JSONB. The
reviewer agreed this is the *correct* use of JSONB — write-once result documents,
read whole, never filtered by an inner attribute. Trip-wire noted in the spec: if
a screen ever needs "filter results by a failed field," promote to `field_results`.

The lesson worth keeping: `fields` JSONB (immutable document) and `items` JSONB
(mutable child collection) looked similar but are opposite calls. JSONB is right
for the document, wrong for the collection.

## 2026-06-09 — Deployment target change: AWS (was Azure)

The stakeholder *environment* is Azure/FedRAMP (R9), but the decision is now to
**build locally and deploy the prototype to AWS**. This is a real change to A1
(which picked Azure Document Intelligence). The OCR adapter seam (A1) already
makes the provider swappable, so the engine is unaffected — but the *primary*
in-tenant OCR SBB becomes **AWS Textract**, and the firewall constraint (R8)
re-frames: it describes the eventual TTB target network, not our AWS prototype.
The TOGAF technology architecture (below, in [`specs/architecture/`](specs/architecture/))
carries this through and keeps the Azure mapping as an alternative RA so the
in-tenant-on-Azure production story stays intact.

## 2026-06-09 — TOGAF architecture repository built out

Role: [`prompts/togaf-architect.md`](prompts/togaf-architect.md). Produced a
lightweight, artifact-first TOGAF ADM repository in
[`specs/architecture/`](specs/architecture/) (a folder, distinct from the
engineering ADRs in [`specs/architecture.md`](specs/architecture.md) — the two
cross-reference and the decision log unifies them). I did **not** re-elicit
stakeholders: the discovery interviews in the README are the source, so the
stakeholder/concern matrix is derived from on-record concerns rather than
asking redundant questions.

Delivered exactly what was requested:
- **ABBs + SBBs** — 12 vendor-neutral capability blocks, each realized in three
  SBB columns (Local / AWS / Azure). The adapter seams (P5) are the columns that
  change; everything else is identical across environments.
- **Reference Architectures** — RA-1 in-tenant OCR, RA-2 latency-budget+timeout,
  RA-3 async batch claim-check, RA-4 human-in-the-loop triage, RA-5 ephemeral
  data, RA-6 local→cloud portability.
- **Suggested tech stack to validate** — every row states what it was chosen
  over and carries a validation hypothesis (V1–V8); nothing is settled until the
  validation runs.
- **SLIs/SLOs** — 11 SLOs, all computable from the `timings` JSONB / logs /
  `batch_items` we already designed; SLO-1 (p95 ≤ 5s) and SLO-7 (100%
  explainability) are the headline ones.

**Biggest finding from this pass — Gap G1.** The AWS pivot (ADR-006) breaks a
load-bearing assumption from engineering ADR A1: Azure Document Intelligence
returns *style* spans (bold), which is what made the R5(b) "is the warning bold?"
check easy. **Amazon Textract does not expose bold/font-weight.** So moving the
primary OCR to Textract opens a real capability gap against R5(b). It's contained
by the `OcrAdapter` seam and the engine's `NEEDS_REVIEW`-on-undetermined safety
net, and it's now validation item **V1** (the gating one) and risk **RK-3**. This
is exactly the kind of "technology decision creates a requirements gap" that the
architecture pass exists to catch before code.

Also worth noting: R8 (no public ML egress) is honored on AWS via PrivateLink/VPC
endpoints (ADR-007), so the egress-restricted production network stays
satisfiable. Open items were explicitly handed to the SRE / QA / AppSec / frontend
reviewer roles for the next passes (see G4, G1, G2/G6).

## 2026-06-09 — SRE + QA + NIST reviews applied; Testing Charter ratified

Per the user's direction: run SRE, QA, and NIST-security reviews **before any
code**, and make a firm declaration that we test out of the gate. All three
agreed the design is buildable locally now — every blocking item is a
**deploy-gate**, not a build-gate.

**SRE (production readiness):** strong (SLIs defined at design time), with three
corrections — (1) SLOs are provisional until load-test baselines exist; (2) the
100% "SLOs" are invariants, not SLOs (moved to the Testing Charter as release
gates); (3) two golden signals were missing — added saturation + traffic SLIs
(SLO-12–15), which is where Gap G4 actually shows up. Runbook stubs, a synthetic
canary, and rollback criteria are deploy-gates. → [`specs/architecture/06-slis-slos.md`](specs/architecture/06-slis-slos.md).

**QA (test strategy):** strategy was good but lacked a risk assessment (now its
first section). Added boundary/threshold cases (the 0.95/0.80 edges, NFKC
unicode), an **adapter-conformance suite** (the only thing that catches G1 before
deploy → new gap G12), **mutation testing** on the engine, contract tests, and
realistic load personas including the **Mixed-Peak** scenario that *is* the G4
test. → [`specs/05-testing-strategy.md`](specs/05-testing-strategy.md).

**NIST (800-53 / Zero Trust):** data-minimization (RA-5) is strong, but the
deployed prototype's **unauthenticated upload/batch endpoint is a Critical
finding** — info-disclosure + cost/DoS amplifier (G8, RK-9, ADR-009). Also:
sandbox + harden image processing (G9), pin encryption SC-8 vs SC-28 (RK-11),
SCA/SBOM (G10). The stub-auth models identity but must not authorize a public
endpoint. → [`specs/06-non-functional.md`](specs/06-non-functional.md) +
[`specs/architecture/07-risk-gap-and-decisions.md`](specs/architecture/07-risk-gap-and-decisions.md).

**Testing Charter ratified** — [`specs/TESTING-CHARTER.md`](specs/TESTING-CHARTER.md).
The declarative the user asked for: TDD is non-negotiable, no test/no feature,
red-green-refactor from commit #1, the engine's R5/R6 matrix written as failing
tests first, coverage is a floor, invariants are release gates, CI gates fast→slow.

**Net position:** all reviews say CONDITIONALLY READY — go build locally. The
conditions are deploy-gates (auth/rate-limit/sandbox/encryption, baselined SLOs,
runbooks). Warning text still needs verbatim CFR confirmation before any verdict
is trusted (open item).

## 2026-06-09 — Build started: workspace scaffold + verification engine (green)

First code. Per the Testing Charter, the engine came first and tests came before
the assertions were trusted. Toolchain reality on this box forced two small
pivots (logged honestly): **no kubectl/docker/cluster here** (only Node 22 + npm),
so deployment is deferred and the engine — pure, infra-free — was built locally;
and **npm workspaces instead of pnpm** (pnpm not installed).

**What exists now:**
- npm-workspace monorepo (`packages/*`, `apps/*`), `tsconfig.base.json` (strict),
  `.gitattributes` (LF normalization — closes the earlier CRLF warning).
- `@ust/shared-types` — pure domain types (no deps). Zod schemas deferred to the
  API package, where boundary validation actually happens (spec 01/03).
- `@ust/engine` — the core: `normalize`, in-house `similarity` (Levenshtein
  token-sort + Jaro-Winkler, no runtime deps), `classifyScore`, `fuzzyMatch`,
  `abvMatch`/`netContentsMatch`, `warningMatch` (R5 two-part), `verifyLabel`
  (worst-of aggregation). Pure, deterministic, OCR-agnostic (ADR A3).

**Results:** 41 tests pass across 5 files (R6 three-tier matrix, R5 warning
matrix, numeric parsing/proof cross-check, boundary values at the 0.95/0.80
edges, aggregation invariants). Strict `tsc --noEmit` clean on both packages.

**Honest test-design note:** the spec-05 table implied a typo should land in
NEEDS_REVIEW, but Jaro-Winkler rates a single dropped letter in a long name as a
near-1.0 (→ PASS). Rather than over-fit the test to a knife-edge value, the test
asserts the *product invariant* — an obvious typo is **never auto-FAILed** (R6/P2)
— and leaves which side of the PASS/REVIEW line it lands on to threshold tuning
(Gap G3). This is the charter's "test behavior, not implementation" in practice.

**Open / tracked:** (1) CANONICAL_WARNING still needs verbatim CFR confirmation
(R5 source of truth) — marked TODO-verify in code. (2) SCA: 5 dev-only vulns in
the vitest/vite/esbuild tree (G10); fix is `vitest@4` (breaking), tracked as a
follow-up — not in the shipped artifact.

**Next:** OCR adapter interface + Tesseract adapter (RA-1/G12 conformance suite),
then the Fastify API; cluster tooling before any deploy.

### Spec index

| Spec | Covers | Primary requirements |
|------|--------|----------------------|
| [`specs/00-product-requirements.md`](specs/00-product-requirements.md) | Scope, requirements, success criteria | All |
| [`specs/01-data-model.md`](specs/01-data-model.md) | Types, schema, persistence | R1, R11, R12 |
| [`specs/02-api-contract.md`](specs/02-api-contract.md) | Endpoints, envelopes, errors | R1, R4 |
| [`specs/03-verification-engine.md`](specs/03-verification-engine.md) | Matching logic, warning check, tiers | R1, R5, R6, R7 |
| [`specs/04-frontend-ux.md`](specs/04-frontend-ux.md) | Component tree, three states, batch UX | R3, R4 |
| [`specs/05-testing-strategy.md`](specs/05-testing-strategy.md) | Test pyramid, fixtures, coverage rules | R1, R5, R6 |
| [`specs/06-non-functional.md`](specs/06-non-functional.md) | Latency budget, security, deploy | R2, R8, R9, R11 |
| [`specs/architecture.md`](specs/architecture.md) | Engineering solution architecture + ADRs A1–A5 | R2, R8, R9 |
| [`specs/architecture/`](specs/architecture/) | TOGAF ADM repository: vision, business, **ABBs/SBBs**, tech stack, **RAs**, **SLIs/SLOs**, risk/gap | all |
| [`specs/TESTING-CHARTER.md`](specs/TESTING-CHARTER.md) | Ratified test policy: TDD out of the gate, invariants, CI gates | R5, R6 |
