# Architecture (Hypothetical)

> A proposed architecture for the prototype. "Hypothetical" because nothing is
> built yet — this is the design we'll review and revise. Decision records (A1…)
> capture the *why* and the trade-offs, in the persona's decision-block format.

## System diagram

```
                          ┌─────────────────────────────────────────────┐
                          │                Azure Tenant (R9)              │
                          │                                               │
  ┌──────────┐  HTTPS     │  ┌────────────┐      ┌──────────────────────┐ │
  │  Browser │ ─────────▶ │  │  Node API  │      │ Azure AI Document     │ │
  │ React SPA│            │  │  (Fastify) │ ───▶ │ Intelligence (OCR)    │ │
  │          │ ◀───────── │  │            │ ◀─── │  - confidence         │ │
  └──────────┘   result   │  │  ┌──────┐  │      │  - bounding polygons  │ │
       │ (downscale       │  │  │ OCR  │  │      │  - STYLE spans (bold) │ │ R5
       │  image first)    │  │  │adapter│ │      └──────────────────────┘ │
       │                  │  │  └──────┘  │              ▲                 │
       │                  │  │            │              │ (swap, R8)      │
       │                  │  │  ┌───────────────┐   ┌─────────────┐        │
       │                  │  │  │ Verification  │   │ Tesseract    │       │
       │                  │  │  │ Engine (pure) │   │ container    │       │
       │                  │  │  └───────────────┘   │ (air-gap alt)│       │
       │                  │  │       │              └─────────────┘        │
       │                  │  │  ┌──────────┐   ┌──────────────────┐        │
       │                  │  │  │  Batch   │   │ PostgreSQL        │        │
       │                  │  │  │  worker  │──▶│ results+jobs only │ R11    │
       │                  │  │  └──────────┘   │ (no images/PII)   │        │
       │                  │  │                 └──────────────────┘        │
       │                  │  │  ┌────────────────────────┐                 │
       │                  │  │  │ Blob (short-TTL images) │  swept   R11    │
       │                  │  │  └────────────────────────┘                 │
                          └─────────────────────────────────────────────┘
```

Everything that touches OCR lives **inside the tenant** — no outbound third-party
ML (R8).

## Components

| Component | Tech | Responsibility |
|-----------|------|----------------|
| SPA | React + Vite + Tailwind | The 5-screen UI; client-side image downscale; React Query polling |
| API | Node + Fastify + Zod | Validation, routing, envelopes, auth boundary |
| OCR adapter | TS interface | Single seam between engine and OCR provider; swappable (R8) |
| OCR provider | Azure Document Intelligence (primary) / Tesseract container (alt) | Image → text + confidence + polygons + style |
| Verification engine | Pure TS | Matchers, three-tier verdict, warning check (R5/R6) |
| Batch worker | In-process queue | Drains batch jobs, bounded concurrency |
| Datastore | PostgreSQL + Drizzle | Results + job metadata only (R11) |
| Transient store | Azure Blob, short TTL | Batch images during processing; auto-purged |

---

## A1 — OCR: Azure Document Intelligence in-tenant, behind a swappable adapter

## Decision: Use Azure AI Document Intelligence as the primary OCR, accessed inside the tenant, isolated behind an `OcrAdapter` interface with a Tesseract-container fallback.

**Context:** Two hard requirements collide. R2 wants the fastest OCR; R8 forbids
the usual fast path (hosted cloud-vision SaaS) because the firewall blocks
outbound ML endpoints — the exact failure that sank the prior vendor and
produced their 30–40s times. Separately, R5 needs *typography* (is
`GOVERNMENT WARNING:` bold and uppercase?), which plain text-only OCR can't tell
us.

**Choice:** Azure Document Intelligence. It is FedRAMP-authorized (R9), runs
inside the Azure tenant (so it is *not* a blocked outbound domain, satisfying
R8), is fast enough for the 2.5s OCR slice of the budget, and crucially returns
**word-level confidence, bounding polygons, and style spans (bold/handwritten)**
— style spans are what make the R5 typography check possible. All OCR access
goes through one `OcrAdapter` interface so the provider is a config swap
(`OCR_PROVIDER`), not a code change.

**Tradeoffs:** Gained — speed, in-tenant compliance, and the style metadata R5
needs, with provider independence via the adapter. Lost — a hard dependency on
an Azure-native service; a fully air-gapped site without Document Intelligence
must fall back to the Tesseract container, which is weaker on style detection
(its warning typography checks will more often return `NEEDS_REVIEW` rather than
a confident verdict). That degradation is acceptable and explicit, not silent.

---

## A2 — Single verify is synchronous; batch is asynchronous

## Decision: `POST /api/verify` blocks and returns the result; `POST /api/batch` returns a job id immediately and is processed by a worker.

**Context:** R2 (5s) is about an agent reviewing one label and needing an answer
now. R4 (300-item dumps) cannot meet a 5s bound and shouldn't try.

**Choice:** Two paths. Synchronous verify inside the 5s budget; asynchronous
batch with progress polling and per-item isolation.

**Tradeoffs:** Gained — each path is optimized for its actual use; a batch can't
break the interactive p95. Lost — two code paths to maintain and a bit of
client complexity (polling). Worth it; conflating them would break one or the
other.

**Crash recovery (added after DB Engineer review, 2026-06-09):** the in-process
queue's "lose jobs on crash" risk is mitigated at the data layer, not the app
layer. Workers claim items with `SELECT ... FOR UPDATE SKIP LOCKED` and stamp
`claimed_at`; a reaper requeues any item stuck in `processing` past a timeout. So
a worker crash leaves durable, recoverable state in `batch_items` rather than
lost in-memory work. See [`01-data-model.md`](01-data-model.md). A durable queue
(Service Bus / SQS) remains the production path.

---

## A3 — Verification engine is pure and OCR-agnostic

## Decision: The engine takes already-extracted fields and returns verdicts; it performs no I/O and knows nothing about OCR or the DB.

**Context:** R5/R6 logic is the product's core value and the part most likely to
need tuning and the most important to test exhaustively.

**Choice:** Pure deterministic functions, OCR upstream, persistence downstream.
Thresholds injected from config (R6/R7 tuning without redeploy).

**Tradeoffs:** Gained — the entire R5/R6 matrix is unit-testable with no OCR or
DB, and the matcher logic can't be polluted by I/O concerns. Lost — a little
plumbing to map provider output into the engine's `ExtractedField` shape (lives
in the adapter). Cheap insurance.

---

## A4 — Store results, not artifacts (R11)

## Decision: PostgreSQL holds verification results + job metadata only; images live in a short-TTL blob and are purged; results carry a retention expiry and are swept.

**Context:** Federal PII/retention concerns are real, but the brief says don't
store sensitive data for the prototype.

**Choice:** No durable image storage; minimal result retention with an automatic
sweeper; nothing sensitive in logs.

**Tradeoffs:** Gained — small attack surface, easy compliance story, simple swap
to a real retention policy later. Lost — can't re-run a verification after the
image is purged (must re-upload). Fine for a prototype.

---

## A5 — Postgres now, even though the prototype is light

## Decision: Use PostgreSQL via Drizzle rather than SQLite or in-memory.

**Context:** Batch needs durable job/progress state that survives a worker
restart; the team is on Azure with managed Postgres available; production parity
matters for an honest latency/scale story.

**Choice:** Postgres with reversible migrations.

**Tradeoffs:** Gained — durability, real indexes, dev/prod parity, a credible
path to production. Lost — slightly heavier local setup than SQLite (mitigated
with a container). Acceptable.

---

## Known risks (flagged for review)

| Risk | Where | Owner review |
|------|-------|--------------|
| Batch OCR contention starves interactive verify (R2) | [`06-non-functional.md`](06-non-functional.md) | SRE / capacity |
| In-process queue loses jobs on crash | this doc, A2 | SRE / DevOps |
| Tesseract fallback degrades R5 typography accuracy | A1 | QA / AppSec |
| Threshold tuning (0.95/0.80) is a guess until real data | [`03-verification-engine.md`](03-verification-engine.md) | Data / QA |
| No real auth in prototype | [`06-non-functional.md`](06-non-functional.md) | AppSec |

These are deliberately surfaced so the reviewer personas in
[`../review_roles/`](../review_roles/) have concrete targets. The design journal
([`../design.md`](../design.md)) will record how each is resolved.
