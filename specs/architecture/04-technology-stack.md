# Phase D — Suggested Technology Stack (to be validated)

> Per the persona's rule: no technology recommended without stating **what it was
> chosen over and why**. Every row below is a *hypothesis* with a validation
> method — nothing here is settled until the validation column is green.

## Suggested stack

| Layer (ABB) | Recommended | Chosen over | Why |
|-------------|-------------|-------------|-----|
| Language | TypeScript (strict) | Python, Go | One language across UI + API + engine; types as the contract; team default |
| Frontend (ABB-9) | React + Vite + Tailwind | Next.js, plain JS | SPA is enough (no SSR need); Vite fast; Tailwind keeps the simple UI consistent (R3) |
| Frontend state | React Query + Zustand | Redux | Server-state (polling) vs UI-state cleanly split; less boilerplate |
| API (ABB-8) | Node + Fastify | Express, NestJS | Faster than Express, lighter than Nest; first-class schema validation hooks |
| Validation | Zod | Joi, class-validator | Infers TS types from one schema; boundary validation (R11) |
| Engine (ABB-3) | Pure TS + a string-similarity lib | bespoke only | Deterministic, unit-testable; Jaro-Winkler/token-sort off the shelf (R6) |
| **OCR (ABB-2) — local** | **Tesseract (container)** | cloud-only | No external dep; dev parity offline; weaker on style (acceptable in dev) |
| **OCR (ABB-2) — AWS** | **Amazon Textract** ⚠️ | Rekognition (no doc OCR), self-hosted Tesseract on AWS, Azure DI | Managed, in-VPC via PrivateLink (RA-1), strong text+geometry+confidence — **but no bold/style: see G1** |
| Datastore (ABB-6) | PostgreSQL (Docker → RDS) | SQLite, DynamoDB | Durable job/progress state; `SKIP LOCKED`; real indexes; dev/prod parity (engineering ADR A5) |
| ORM | Drizzle | Prisma | Thin, SQL-first, reviewable migrations (DB-engineer rule: review the SQL) |
| Queue (ABB-5) — local | In-proc + Postgres claim | Redis/Bull | One fewer moving part locally; claim via SKIP LOCKED |
| Queue (ABB-5) — AWS | SQS | Step Functions, Kafka | Simplest durable queue; matches batch fan-out; cheap |
| Compute (AWS) | ECS Fargate | Lambda, EC2 | OCR + warm engine favor a long-lived container over Lambda cold starts (R2); no server mgmt |
| Transient store (ABB-7) | MinIO → S3 (lifecycle TTL) | EFS, DB blobs | Object store with built-in TTL purge (R11) |
| CDN/UI host | S3 + CloudFront | Amplify | Static SPA; cheap; cacheable |
| Secrets (ABB-12) | `.env` → Secrets Manager | hardcode (never) | No secrets in source (R11) |
| Observability (ABB-11) | pino + OpenTelemetry → CloudWatch | bespoke logging | Structured logs + the latency telemetry SLOs need (R2) |
| Tests | Vitest + Playwright | Jest + Cypress | Vite-native, fast; Playwright for the accessible-journey e2e (R3) |
| Local orchestration | Docker Compose | k8s/kind | Compose is enough for the prototype (P8); k8s is gold-plating |

## Local-first topology (build this first)

```mermaid
graph TD
    Dev["Developer browser :5173"] --> Vite["Vite dev (ABB-9)"]
    Dev -->|/api :3000| API["Fastify API (ABB-8)"]
    subgraph Compose["docker compose"]
        API --> PG["postgres:16 (ABB-6)"]
        API --> Tess["tesseract sidecar (ABB-2)"]
        API --> Minio["minio (ABB-7)"]
    end
```

Local parity with AWS is deliberate (RA-6): same Postgres, an object store with
TTL semantics (MinIO ≈ S3), and the OCR behind the same `OcrAdapter` so the only
real difference between `make dev` and AWS is which SBBs the adapters point at.

## AWS deployment topology (prototype target)

```mermaid
graph TD
    U["Agent"] --> CF["CloudFront → S3 (UI)"]
    U --> ALB["ALB (HTTPS)"]
    ALB --> ECS["ECS Fargate: API + workers"]
    subgraph VPC["VPC (private subnets)"]
        ECS --> RDS["RDS PostgreSQL"]
        ECS -->|PrivateLink| TX["Textract endpoint (RA-1)"]
        ECS -->|VPC endpoint| S3T["S3 (transient images, TTL)"]
        ECS --> SQS["SQS"]
    end
    ECS --> CW["CloudWatch / OTel"]
    ECS --> SM["Secrets Manager"]
```

OCR and S3 reached via **VPC endpoints / PrivateLink** so traffic never traverses
the public internet — this honors the *spirit* of R8 (no public egress to ML
endpoints) even though the prototype runs on commercial AWS. See RA-1.

## Validation checklist — "to be validated" means these run before we commit

| # | Hypothesis | How we validate | Pass criteria | Blocks |
|---|-----------|-----------------|---------------|:------:|
| V1 | **Textract returns enough to do the R5(b) bold check** | Run Textract on bold vs non-bold warning crops; inspect response for any style/weight signal | A usable bold signal exists, OR a documented fallback works | **G1** |
| V2 | Textract p95 fits the ~2.5s OCR slice | Load test on representative labels | p95 OCR ≤ 2.5s | R2 |
| V3 | Tesseract local accuracy is adequate for dev | Run fixture set; compare field extraction to ground truth | Acceptable for dev; gaps documented | dev |
| V4 | Postgres `SKIP LOCKED` drains 300 items without starving interactive verify | Concurrent batch + single-verify load test | Single-verify p95 ≤ 5s while batch runs | R2/R4 |
| V5 | S3 lifecycle TTL actually purges transient images | Upload, wait, confirm deletion | 100% purged within window | R11 |
| V6 | CloudFront+S3 SPA loads fast on low-end devices | Lighthouse on a throttled profile | Usable, no layout shift (R3) | R3 |
| V7 | Textract cost envelope is defensible to leadership | Price per page × 150k/yr projection | Documented, within rough budget | sponsor |
| V8 | FedRAMP path is real (future) | Confirm Textract/RDS availability in GovCloud or Azure Gov | Documented production path exists | R9 |

**V1 is the gating validation.** If Textract can't support the bold check and no
fallback is acceptable, ABB-2's AWS SBB changes (e.g. Document Intelligence for
the warning sub-check, or a stroke-width heuristic). The adapter seam (P5) means
this is contained to one block.
