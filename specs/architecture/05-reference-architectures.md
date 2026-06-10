# Reference Architectures (RAs)

> Named, reusable patterns we apply across the system. Each RA states the
> problem, the solution shape, where it's used, and the trade-off. RAs are how we
> keep decisions consistent — when a new feature appears, we reach for an
> existing RA before inventing a shape.

## RA-1 — In-Tenant OCR (no public egress)

**Problem:** External ML endpoints are blocked at the TTB firewall (R8); the
prior vendor failed partly because of this. Even on AWS we should not depend on
public-internet calls to an ML service.

**Solution shape:** OCR is reached only from inside the trust boundary —
**Azure: an in-tenant cognitive service; AWS: Textract via a VPC Interface
Endpoint (PrivateLink)**; **local: a Tesseract container**. Access is always
behind the `OcrAdapter` (P5). No code path calls a public ML URL.

```mermaid
graph LR
    Engine["Verification Engine"] -->|OcrAdapter| EP["VPC Endpoint / in-tenant service"]
    EP --> OCR["OCR (Textract / Document Intelligence / Tesseract)"]
    Engine -.->|never| Net["public internet ML API ❌"]
```

**Used by:** ABB-2 in every environment. **Trade-off:** VPC endpoints/PrivateLink
add setup and a small cost; gained — the egress-restricted production network
(R8) is satisfiable without re-architecting.

## RA-2 — Synchronous Request with Latency Budget + Hard Timeout

**Problem:** Single-label verify must return in p95 ≤ 5s (R2), and a slow "no"
beats an infinite spinner for the target user (R3).

**Solution shape:** A fixed latency budget per stage with a **hard timeout on the
slow dependency (OCR ~3s)** that fast-fails to `504 OCR_TIMEOUT` rather than
hanging. Business outcomes (`FAIL`) are `200`s — only infrastructure failures are
errors.

**Used by:** `POST /api/verify` (ABB-8). Budget breakdown in
[`../06-non-functional.md`](../06-non-functional.md). **Trade-off:** a hard
timeout can reject a label that would have succeeded in 5.5s; accepted, because
predictable latency is the adoption requirement (P1).

## RA-3 — Asynchronous Batch with Claim-Check + Worker Pool

**Problem:** 200–300-label dumps (R4) can't meet a 5s bound and must not starve
interactive verify.

**Solution shape:** Submit returns `202 { batchId }` immediately. Items land in a
durable store; a **bounded** worker pool claims them with `FOR UPDATE SKIP
LOCKED` (+ `claimed_at` reaper for crash recovery); progress is **derived**, not
counted in app code; the client polls.

```mermaid
graph LR
    API["POST /api/batch → 202"] --> DB[("batch_items")]
    DB -->|SKIP LOCKED claim| W1["worker"]
    DB --> W2["worker"]
    W1 --> R[("results")]
    W2 --> R
    Reaper["reaper: requeue stale 'processing'"] --> DB
```

**Used by:** ABB-5. **Trade-off:** two code paths (sync + async) to maintain;
gained — batch can't break R2, and bounded concurrency is the knob that protects
the interactive path (see Gap G4). Concurrency cap is config, not hardcoded.

## RA-4 — Human-in-the-Loop Triage (three-tier verdict)

**Problem:** Binary match/no-match either auto-rejects obvious equivalents (Dave's
"STONE'S THROW", R6) or auto-passes typos (dangerous).

**Solution shape:** Every field resolves to `PASS` / `NEEDS_REVIEW` / `FAIL`. The
system clears `PASS`, routes `NEEDS_REVIEW`/`FAIL` to a human with the evidence
(crop, reason, score). The machine **advises**; the agent decides (P2).

```mermaid
graph TD
    F["Field result"] --> V{verdict}
    V -->|PASS| Clear["auto-cleared (agent confirms)"]
    V -->|NEEDS_REVIEW| Human["triage queue + evidence"]
    V -->|FAIL| Human
```

**Used by:** ABB-3, ABB-9. **Trade-off:** more `NEEDS_REVIEW` than a brittle
binary would surface; gained — trust, which is the difference between adoption
and abandonment (P1, P2).

## RA-5 — Ephemeral Data / Retention-Bound Store

**Problem:** PII and federal retention concerns; the brief says store nothing
sensitive in the prototype (R11).

**Solution shape:** Images are transient (object store with TTL lifecycle, or
in-memory for single verify); results carry `retention_expires_at` and a sweeper
hard-deletes them; logs carry no image bytes or full PII.

**Used by:** ABB-6, ABB-7, ABB-11. **Trade-off:** can't re-run a verification
after purge (must re-upload); gained — minimal compliance surface and a clean
swap to a real records policy later. Production path: range-partition results and
`DROP PARTITION` (see [`../01-data-model.md`](../01-data-model.md)).

## RA-6 — Twelve-Factor Local→Cloud Portability

**Problem:** "Build locally, deploy to AWS" (and maybe Azure later) without
forking the codebase.

**Solution shape:** External capabilities behind adapters (`OcrAdapter`,
`QueueAdapter`, `BlobAdapter`, `AuthContext`); all environment differences in
config/env (12-factor); Docker Compose locally mirrors the AWS SBBs (Postgres,
MinIO≈S3, Tesseract≈Textract). `make dev` and AWS differ only in which SBB each
adapter targets.

**Used by:** all adapter-seam ABBs (see [`03-building-blocks.md`](03-building-blocks.md)).
**Trade-off:** a little indirection and adapter-conformance testing; gained — the
Azure↔AWS↔local moves are config, not rewrites (P5). This is what made the
Azure→AWS pivot (ADR-006) cheap.
