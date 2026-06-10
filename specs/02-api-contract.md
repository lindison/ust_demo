# 02 — API Contract

> Pass 2 of 4 (API). REST. Consistent envelopes. Explicit failure modes. Input
> validated at the boundary with Zod before anything touches the engine.

## Envelope

```ts
// Success
{ data: T, meta?: { ... } }

// Error — never leak stack traces (R11/security)
{ error: { code: string, message: string, details?: unknown } }
```

## Endpoints

| Method | Path | Purpose | Req |
|--------|------|---------|-----|
| `POST` | `/api/verify` | Verify a **single** label against application data | R1, R2 |
| `POST` | `/api/batch` | Submit a **batch** (≤ 300 items) | R4 |
| `GET` | `/api/batch/:id` | Batch job status + per-item progress | R4 |
| `GET` | `/api/results/:id` | Fetch one verification result | R1 |
| `GET` | `/api/healthz` | Liveness (OCR adapter reachable?) | ops |

### `POST /api/verify`

`multipart/form-data`: `image` (file) + `application` (JSON matching
`ApplicationDataSchema`).

This is the path that must satisfy **R2 (p95 ≤ 5s)**. It is synchronous: the
response *is* the result.

**Responses**

| Status | When | Body |
|--------|------|------|
| `200` | Verified (any verdict — `PASS`/`NEEDS_REVIEW`/`FAIL` is *data*, not an error) | `{ data: VerificationResult }` |
| `400` | Malformed `application` JSON / missing image / unsupported mime | `{ error: { code: 'INVALID_INPUT', ... } }` |
| `413` | Image exceeds size cap | `{ error: { code: 'IMAGE_TOO_LARGE', ... } }` |
| `422` | Image unreadable by OCR (R7 boundary: total failure) | `{ error: { code: 'OCR_UNREADABLE', ... } }` |
| `504` | OCR exceeded latency budget (R2 guard) | `{ error: { code: 'OCR_TIMEOUT', ... } }` |
| `500` | Unexpected | `{ error: { code: 'INTERNAL', message: 'Internal error' } }` |

> **Design note (R2 guard):** the OCR call has a hard timeout inside the 5s
> budget (see latency budget, [`06-non-functional.md`](06-non-functional.md)).
> Exceeding it returns `504` fast rather than hanging — a slow "no" beats an
> infinite spinner for a 73-year-old user (R3).

> **Design note (R6):** a `FAIL` verdict is a **200**, not a 4xx. The request
> succeeded; the label failed. Conflating these would make the frontend treat
> normal business outcomes as errors.

### `POST /api/batch`

`multipart/form-data`: `images[]` (≤ 300 files) + `applications` (JSON array,
index-aligned with files). Returns immediately — **does not** wait for
processing (R4; the 5s budget does not apply to batch — see design journal).

| Status | When | Body |
|--------|------|------|
| `202` | Accepted, queued | `{ data: { batchId }, meta: { total } }` |
| `400` | Count mismatch (images vs applications) / over 300 / empty | `{ error: { code: 'INVALID_BATCH', ... } }` |

### `GET /api/batch/:id`

Polled by the frontend for progress (React Query refetch interval).

| Status | Body |
|--------|------|
| `200` | `{ data: BatchJob }` |
| `404` | `{ error: { code: 'NOT_FOUND', ... } }` |

### `GET /api/results/:id`

| Status | Body |
|--------|------|
| `200` | `{ data: VerificationResult }` |
| `404` | unknown id, or result swept past retention (R11) → `{ error: { code: 'NOT_FOUND', ... } }` |

## Error codes (closed set)

| Code | HTTP | Meaning |
|------|------|---------|
| `INVALID_INPUT` | 400 | Body failed Zod validation |
| `INVALID_BATCH` | 400 | Batch shape/count invalid |
| `IMAGE_TOO_LARGE` | 413 | Over size cap |
| `OCR_UNREADABLE` | 422 | OCR returned nothing usable |
| `OCR_TIMEOUT` | 504 | OCR exceeded budget |
| `NOT_FOUND` | 404 | Unknown/expired id |
| `INTERNAL` | 500 | Unhandled; message is generic |

## Cross-cutting

- **Validation:** Zod on every request body/params. Reject before the engine.
- **Limits:** per-file size cap and batch count cap enforced at the edge
  (config/env, not hardcoded).
- **Logging:** structured — `{ event, resultId|batchId, verdict, ocrMs, totalMs }`.
  Never log image bytes or full PII (R11).
- **Auth:** prototype uses a pass-through auth middleware *shaped* like the real
  one (reads a principal, currently a stub) so production auth is a swap, not a
  rewrite. See [`06-non-functional.md`](06-non-functional.md).
