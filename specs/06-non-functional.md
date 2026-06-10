# 06 — Non-Functional Requirements

## Latency budget (R2 — p95 ≤ 5s, single label)

The whole architecture is shaped by this number. Budget breakdown (target p95):

| Stage | Budget | Notes |
|-------|--------|-------|
| Client upload (downscaled image) | ~0.5s | client compresses first (see frontend spec) |
| Server receive + preprocess | ~0.3s | size check, normalize |
| **OCR** | **~2.5s** | the dominant cost; hard timeout here |
| Verification engine | < 0.05s | pure string work |
| Serialize + render | ~0.5s | |
| **Headroom** | **~1.1s** | absorbs variance, keeps p95 honest |

**Guards:**
- OCR call has a hard timeout (~3s) → returns `504 OCR_TIMEOUT` rather than
  hanging. A fast "try again" beats an infinite spinner for the target user (R3).
- The 5s budget applies to **single** verify only. Batch (R4) is async and
  explicitly exempt — see design journal.

## Firewall / network (R8)

- **No outbound calls to third-party ML endpoints.** This killed the prior
  vendor. OCR must be a service inside the Azure tenant (Document Intelligence)
  or a self-hosted container — not an external SaaS the firewall will block.
- The deployment should function with outbound internet to arbitrary domains
  disabled. Dependency installation happens at build time, not runtime.

## Security & privacy (R11)

This is a prototype — "don't do anything crazy" — but we build the *shape* of
the secure design so production is a swap, not a rewrite.

- **No durable PII/image storage.** Images are transient (in-memory or short-TTL
  blob, auto-purged). Results carry `retention_expires_at` and are swept.
- **No secrets in source.** All config via env vars / Azure Key Vault. `.env` is
  gitignored; nothing committed.
- **Input validated at the boundary** (Zod) before reaching the engine —
  malformed input, oversized files, wrong mime all rejected at the edge.
- **No stack traces to clients.** `500` returns a generic message; details go to
  structured logs only.
- **Logs carry no image bytes and no full PII** — `{ event, resultId, verdict,
  ocrMs, totalMs }`, not the warning text or producer address.
- **Auth boundary stubbed, not absent.** A middleware reads a principal (stub
  today). Production drops in real auth (JWT + httpOnly cookie + refresh
  rotation, RBAC) without touching routes or the engine. Tokens never in
  localStorage or React state.

## Security hardening — NIST review additions (2026-06-09)

Folded in from the NIST 800-53 review. None block local build; S1–S3 are
**deploy-gates** for the AWS prototype. Threat model and control mapping live in
[`architecture/07-risk-gap-and-decisions.md`](architecture/07-risk-gap-and-decisions.md).

| # | Control | Requirement |
|---|---------|-------------|
| S1 | `[AC-3]` `[IA-2]` `[SC-7]` `[SC-5]` | **The deployed prototype is NOT public.** Network-restrict the API (ALB + WAF/IP allowlist, or Cognito) **and** rate-limit; per-client batch quotas on top of `MAX_BATCH_ITEMS`. An unauthenticated OCR endpoint is both an info-disclosure and a cost-amplification risk. The stub auth (ADR boundary) models identity — it does not authorize an internet-facing endpoint. |
| S2 | `[SI-10]` `[AC-6]` | Image validation beyond size: pixel-dimension cap, content-type sniffing (not extension), decompression-bomb rejection. **Sandbox OCR** as a least-privilege task with egress only to the OCR endpoint — assume the image is hostile. |
| S3 | `[SC-8]` + `[SC-28]` | TLS 1.2+ everywhere incl. PrivateLink (in transit, SC-8); KMS encryption at rest on RDS **and** S3 (SC-28). Results hold producer name/address (PII) for the retention window. These are distinct controls — specify both. |
| S4 | `[SR-3]` `[SR-11]` | SCA + SBOM + pinned versions in CI for OCR/image libs (Tesseract/ImageMagick have CVE history). |
| S5 | `[AU-9]` `[SI-12]` | Append-only, PII-free audit logs (PII-free already specified above). |

**Zero Trust (SP 800-207):** PrivateLink (ADR-007) satisfies `[SC-7]`, but ZT
does not trust the internal network — "verify explicitly" means the auth boundary
must be real, not stubbed, before deploy. Residual risk with S1–S3 applied:
Low–Medium (acceptable for a no-sensitive-data prototype). Without them: High.

## Config (env vars — nothing hardcoded)

| Var | Purpose |
|-----|---------|
| `PORT` | API port |
| `DATABASE_URL` | Postgres connection |
| `OCR_PROVIDER` | `azure-di` \| `tesseract` (selects adapter) |
| `OCR_ENDPOINT` / `OCR_KEY` | Document Intelligence (in-tenant) creds — from Key Vault |
| `OCR_TIMEOUT_MS` | hard OCR timeout (R2 guard) |
| `PASS_THRESHOLD` / `REVIEW_THRESHOLD` / `CONF_FLOOR` | engine tuning (R6/R7) without redeploy |
| `MAX_IMAGE_BYTES` | per-file size cap |
| `MAX_BATCH_ITEMS` | batch cap (default 300, R4) |
| `RESULT_RETENTION_HOURS` | retention sweep window (R11) |

Anything that differs between dev and prod is an env var, not source.

## Observability

- Structured logs (JSON) with the latency breakdown — so a p95 regression can be
  attributed to OCR vs transfer vs matching.
- `/api/healthz` checks OCR adapter reachability and DB — used by the platform's
  health probe.
- Per-result `timings` persisted (data model) so we can chart R2 compliance over
  time.

## Scale notes (prototype-honest)

- Single verify is stateless and horizontally scalable behind the OCR service.
- Batch worker concurrency is bounded (config) so a 300-item dump doesn't
  saturate OCR and blow the single-verify p95 for an agent working interactively
  at the same time. **This contention is the main scaling risk** and is called
  out for the SRE review.
- The in-process batch queue is a prototype choice; production would use a
  durable queue (Azure Service Bus / Storage Queues). Documented trade-off.
