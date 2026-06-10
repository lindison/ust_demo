# 01 — Data Model

> Pass 1 of 4 (Data). Types first, then persistence. Everything is TypeScript
> strict; no `any`. Runtime validation via Zod at every boundary.

## Persistence boundary (R11)

The prototype stores **verification results and job metadata** — never durable
raw label images or application PII beyond a short retention window.

- **Label image:** held in memory for the request, or in a short-TTL blob
  (≤ 1h, auto-purged) for batch. Never written to the results DB.
- **Application data:** the field values are needed to render results, so they
  live in the results row, but the row carries a `retention_expires_at` and is
  hard-deleted by a sweeper. For a real deployment this becomes a
  document-retention-policy concern (deferred, see design journal).

## Core domain types

```ts
// The application data the agent is verifying against (R10: supplied, not fetched from COLA)
export interface ApplicationData {
  brandName: string;
  classType: string;
  alcoholContent: { abvPercent: number; proof?: number };
  netContents: { value: number; unit: 'mL' | 'L' | 'fl oz' };
  producer: { name: string; address: string };
  countryOfOrigin?: string;        // required only for imports (R12)
  beverageType: 'beer' | 'wine' | 'spirits';
}

// What OCR pulled off the artwork, with provenance for explainability/R7
export interface ExtractedField {
  field: VerifiableField;
  rawText: string;                 // exactly what OCR saw
  confidence: number;              // 0..1 from OCR; drives NEEDS_REVIEW on low conf (R7)
  boundingPolygon?: number[];      // for "show me where on the label" UX
  styles?: { isBold: boolean; isUppercase: boolean }; // R5 typography
}

export type VerifiableField =
  | 'brandName' | 'classType' | 'alcoholContent'
  | 'netContents' | 'producer' | 'countryOfOrigin' | 'governmentWarning';

// Three-tier verdict — the core product decision (R6). NOT a boolean.
export type Verdict = 'PASS' | 'NEEDS_REVIEW' | 'FAIL';

export interface FieldResult {
  field: VerifiableField;
  verdict: Verdict;
  expected: string;                // from ApplicationData
  found: string | null;            // from OCR; null = not located on label
  score?: number;                  // similarity 0..1 for fuzzy fields
  reason: string;                  // human-readable: WHY this verdict (drives trust, R3)
  evidence?: ExtractedField;       // provenance
}

export interface VerificationResult {
  id: string;                      // uuid
  status: 'completed' | 'failed';
  overallVerdict: Verdict;         // worst-of the field verdicts, with rules (see engine spec)
  fields: FieldResult[];
  warnings: string[];              // non-fatal issues (e.g. "image confidence low", R7)
  timings: { ocrMs: number; matchMs: number; totalMs: number }; // R2 observability
  createdAt: string;               // ISO
}
```

## Batch types (R4)

```ts
// API representation. `completed`/`failed` are DERIVED at read time from the
// batch_items table (see schema), not stored columns — avoids the counter race.
export interface BatchJob {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'completed_with_errors' | 'failed';
  total: number;
  completed: number;               // derived: count(items where status='done')
  failed: number;                  // derived: count(items where status='error')
  items: BatchItemRef[];           // per-item status; results fetched by id
  createdAt: string;
}

export interface BatchItemRef {
  itemId: string;
  filename: string;
  status: 'pending' | 'processing' | 'done' | 'error'; // 'processing' = claimed by a worker (SKIP LOCKED)
  resultId?: string;               // -> VerificationResult.id
  error?: string;                  // isolated per item (R4: partial failures don't sink the batch)
}
```

## Relational schema (PostgreSQL)

Drizzle ORM. Every migration ships a reversible `down` (team rule). Results
schema only — **no image bytes, no full PII archive**. All `status`/`verdict`
columns carry named `CHECK` constraints (the DB is the last line of defense), and
every constraint/index is named explicitly — no ORM-generated names.

> **Revised after DB Engineer review (2026-06-09).** The original design stored
> batch items as a mutable `items jsonb` column with app-maintained counters.
> That was wrong: each item completion rewrote the whole blob (write
> amplification / MVCC bloat) and concurrent workers raced on the counters
> (lost-update). Batch items are now a child table with real FK integrity and
> single-row updates; counters are **derived**, not stored. See
> [`../design.md`](../design.md) for the full rationale.

```sql
-- One result row per verified label. Write-once, read-rarely, bulk-deleted by
-- the retention sweeper. JSONB is the CORRECT choice for `fields`/`warnings`/
-- `timings`: write-once result documents, read whole, never filtered by an
-- inner attribute. Trip-wire: if a screen ever needs "all results where a field
-- failed," promote `fields` to a `field_results` table.
CREATE TABLE verification_results (
    id                   uuid NOT NULL DEFAULT gen_random_uuid(),
    status               text NOT NULL
                         CONSTRAINT vr_status_chk
                         CHECK (status IN ('completed','failed')),
    overall_verdict      text
                         CONSTRAINT vr_verdict_chk
                         CHECK (overall_verdict IN ('PASS','NEEDS_REVIEW','FAIL')),
    fields               jsonb NOT NULL DEFAULT '[]'::jsonb,   -- FieldResult[]
    warnings             jsonb NOT NULL DEFAULT '[]'::jsonb,   -- string[]
    timings              jsonb NOT NULL DEFAULT '{}'::jsonb,   -- latency breakdown (R2)
    batch_id             uuid
                         CONSTRAINT vr_batch_fk
                         REFERENCES batch_jobs(id) ON DELETE SET NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    retention_expires_at timestamptz NOT NULL,                 -- swept after expiry (R11)
    CONSTRAINT vr_completed_has_verdict_chk
        CHECK (status <> 'completed' OR overall_verdict IS NOT NULL),
    PRIMARY KEY (id)
);

CREATE TABLE batch_jobs (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    status      text NOT NULL DEFAULT 'queued'
                CONSTRAINT batch_jobs_status_chk
                CHECK (status IN ('queued','processing','completed',
                                  'completed_with_errors','failed')),
    total       integer NOT NULL CHECK (total > 0),            -- only the immutable total is stored
    created_at  timestamptz NOT NULL DEFAULT now()
    -- completed/failed are DERIVED from batch_items, not stored (no counter race, R4)
);

CREATE TABLE batch_items (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id    uuid NOT NULL
                CONSTRAINT batch_items_batch_fk
                REFERENCES batch_jobs(id) ON DELETE CASCADE,
    filename    text NOT NULL,
    status      text NOT NULL DEFAULT 'pending'
                CONSTRAINT batch_items_status_chk
                CHECK (status IN ('pending','processing','done','error')),
    claimed_at  timestamptz,                                   -- set on claim; reaper requeues stale 'processing'
    result_id   uuid
                CONSTRAINT batch_items_result_fk
                REFERENCES verification_results(id) ON DELETE SET NULL,
    error       text,
    CONSTRAINT batch_items_shape_chk
        CHECK ( (status = 'error'      AND error IS NOT NULL)
             OR (status = 'done'       AND result_id IS NOT NULL)
             OR (status IN ('pending','processing')) )
);
```

### Indexes (justified by access pattern)

```sql
-- Single-verify rows have batch_id = NULL and dominate volume → partial index,
-- so the index only holds the rows that actually belong to a batch.
CREATE INDEX vr_batch_idx ON verification_results (batch_id)
    WHERE batch_id IS NOT NULL;

-- retention_expires_at is monotonic with insert order (append-only). BRIN is a
-- fraction of a B-tree's size and ideal for the sweeper's range scan (R11).
CREATE INDEX vr_retention_brin ON verification_results USING brin (retention_expires_at);

-- Low-cardinality status; the worker only cares about live jobs → partial index.
CREATE INDEX batch_jobs_live_idx ON batch_jobs (status)
    WHERE status IN ('queued','processing');

-- Fetch all items for a batch (progress + results screen) and claim work.
CREATE INDEX batch_items_batch_idx ON batch_items (batch_id);
```

No index on `overall_verdict` yet — the prototype has no "filter by verdict
across all history" screen (the batch screen sorts ≤300 rows in-app). Add it
when that access pattern exists, not before (YAGNI).

### Safe parallel work claiming (R4 + A2 crash recovery)

Bounded-concurrency workers must not grab the same item. Claim with
`FOR UPDATE SKIP LOCKED`; a reaper requeues items stuck in `processing` past a
timeout (covers the "in-process queue loses jobs on crash" risk from
[`architecture.md`](architecture.md) A2):

```sql
UPDATE batch_items
SET status = 'processing', claimed_at = now()
WHERE id = (
    SELECT id FROM batch_items
    WHERE batch_id = $1 AND status = 'pending'
    ORDER BY id
    FOR UPDATE SKIP LOCKED
    LIMIT 1
)
RETURNING *;
```

### Derived progress (replaces stored counters)

```sql
SELECT count(*)                                 AS total,
       count(*) FILTER (WHERE status = 'done')  AS completed,
       count(*) FILTER (WHERE status = 'error') AS failed
FROM batch_items WHERE batch_id = $1;
```

At ≤300 rows/batch this is trivially fast and cannot undercount.

> **Production note (not built):** `verification_results` is an append-only +
> bulk-delete (time-series) workload. The retention sweeper's `DELETE` churns
> dead tuples and leans on autovacuum. The production path is **range
> partitioning by `created_at`** so retention becomes `DROP PARTITION` (instant,
> no vacuum). Deferred for the prototype — plain table + aggressive autovacuum on
> this table is acceptable at prototype scale; partitioning adds a
> partition-maintenance job and a composite `(id, created_at)` PK. Documented so
> we don't pretend the delete pattern is free.

## Validation

Every type that crosses the API boundary has a matching Zod schema
(`ApplicationDataSchema`, etc.) defined alongside it and used in route handlers.
Input is validated **before** it reaches the engine; the engine assumes
well-typed input and never re-validates shape (single responsibility).
