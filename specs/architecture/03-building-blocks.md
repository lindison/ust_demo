# Phase C/D — Building Blocks (ABBs & SBBs)

> **ABB** = a capability (vendor-neutral, stable). **SBB** = a concrete product
> realizing it (changes by environment). The whole point of separating them is
> P5 (portability): we can move from local → AWS → Azure by swapping SBBs while
> the ABBs — and the code that depends on them — stay put.

## Architecture Building Blocks (ABBs)

```mermaid
graph TD
    subgraph Presentation
        ABB9["ABB-9<br/>Web UI"]
    end
    subgraph Edge
        ABB8["ABB-8<br/>API / BFF"]
        ABB10["ABB-10<br/>Identity & Access"]
    end
    subgraph Application
        ABB3["ABB-3<br/>Verification Engine"]
        ABB4["ABB-4<br/>Compliance Rules Store"]
        ABB5["ABB-5<br/>Batch Orchestration"]
        ABB1["ABB-1<br/>Image Ingestion"]
    end
    subgraph Capability
        ABB2["ABB-2<br/>OCR / Doc Extraction"]
    end
    subgraph Data
        ABB6["ABB-6<br/>Result Store"]
        ABB7["ABB-7<br/>Transient Object Store"]
    end
    subgraph Cross
        ABB11["ABB-11<br/>Observability"]
        ABB12["ABB-12<br/>Secret Management"]
    end

    ABB9 --> ABB8
    ABB8 --> ABB10
    ABB8 --> ABB1
    ABB8 --> ABB3
    ABB8 --> ABB5
    ABB1 --> ABB7
    ABB3 --> ABB2
    ABB3 --> ABB4
    ABB5 --> ABB6
    ABB5 --> ABB2
    ABB3 --> ABB6
    ABB2 -.->|confidence + style| ABB3
```

| ABB | Capability | Key contract / why it exists | Requirement |
|-----|-----------|------------------------------|-------------|
| ABB-1 | Image Ingestion | Accept image upload, size/mime guard, downscale | R1, R2 |
| ABB-2 | OCR / Document Extraction | Image → text **+ word confidence + bounding polygon + style (bold/case)**. The style output is non-negotiable — R5(b) depends on it. | R5, R7, R12 |
| ABB-3 | Verification Engine | Pure, deterministic three-tier matching | R1, R5, R6 |
| ABB-4 | Compliance Rules Store | Canonical warning text (27 CFR §16.21) + tunable thresholds | R5, R6 |
| ABB-5 | Batch Orchestration | Queue, claim (SKIP LOCKED), worker pool, progress | R4 |
| ABB-6 | Result Store | Persist results + job metadata; retention-bound | R1, R11 |
| ABB-7 | Transient Object Store | Hold batch images briefly; auto-purge | R11 |
| ABB-8 | API / BFF | REST envelope, Zod validation at the boundary | R1, R4 |
| ABB-9 | Web UI | The 5-screen, three-state, accessible front end | R3 |
| ABB-10 | Identity & Access | Auth boundary (stub now, real later) | security |
| ABB-11 | Observability | Structured logs, latency telemetry, SLI source | R2 |
| ABB-12 | Secret Management | No secrets in source | R11 |

## Solution Building Blocks (SBBs)

The same ABBs, realized in three contexts. **Local** is what we build first;
**AWS** is the prototype deployment target; **Azure** is the documented
production alternative (R9). The adapter seams (P5) are the columns that
*change*; everything else is identical.

| ABB | Local SBB | AWS SBB (prototype target) | Azure SBB (prod alt) | Adapter seam? |
|-----|-----------|----------------------------|----------------------|:-------------:|
| ABB-1 Ingestion | Fastify multipart | Same, behind ALB | Same | no |
| **ABB-2 OCR** | **Tesseract (container)** | **Amazon Textract** ⚠️ | **Azure AI Document Intelligence** | **YES — `OcrAdapter`** |
| ABB-3 Engine | TS library (in-proc) | Same | Same | no (pure) |
| ABB-4 Rules | Constants + env | SSM Parameter Store + env | App Configuration | thin config seam |
| ABB-5 Batch | In-proc workers + Postgres claim | SQS + workers on ECS Fargate | Service Bus + Container Apps | `QueueAdapter` |
| ABB-6 Result Store | PostgreSQL (Docker) | RDS / Aurora PostgreSQL | Azure DB for PostgreSQL | no (SQL) |
| ABB-7 Transient store | MinIO / local FS | S3 + lifecycle TTL | Blob + lifecycle | `BlobAdapter` |
| ABB-8 API/BFF | Fastify (Node) | Fastify on ECS Fargate | Container Apps | no |
| ABB-9 Web UI | Vite dev server | S3 + CloudFront | Static Web Apps | no |
| ABB-10 Identity | Stub middleware | ALB OIDC / Cognito (prod) | Entra ID (prod) | `AuthContext` |
| ABB-11 Observability | pino → stdout | CloudWatch + OTel | App Insights | OTel exporter |
| ABB-12 Secrets | `.env` (gitignored) | AWS Secrets Manager | Key Vault | config provider |

> ⚠️ **ABB-2 on AWS is the critical validation item.** Azure Document
> Intelligence returns *style* spans (bold, handwritten) natively — that is what
> made the R5(b) "is `GOVERNMENT WARNING:` bold?" check straightforward (engineering
> ADR A1). **Amazon Textract does not expose font-weight / bold** in its output.
> Moving the primary OCR to Textract therefore opens a capability gap against
> R5(b). Tracked as **Gap G1** in [`07-risk-gap-and-decisions.md`](07-risk-gap-and-decisions.md)
> and the #1 item on the tech-stack validation list. Options under consideration:
> a glyph stroke-width heuristic on the cropped warning region, the
> `NEEDS_REVIEW`-on-undetermined fallback the engine already supports
> ([`../03-verification-engine.md`](../03-verification-engine.md)), or keeping
> Document Intelligence for the warning sub-check only.

## Component view (C4 Level 2 — AWS realization)

```mermaid
graph TD
    User["Agent browser"] -->|HTTPS| CF["CloudFront + S3<br/>(ABB-9 Web UI)"]
    User -->|/api| ALB["ALB"]
    ALB --> API["Fastify API/BFF<br/>(ABB-8) on ECS Fargate"]
    API --> Auth["Auth boundary (ABB-10)"]
    API --> Engine["Verification Engine (ABB-3)"]
    Engine --> Rules["Rules: SSM + constants (ABB-4)"]
    Engine -->|OcrAdapter| Textract["Amazon Textract (ABB-2) ⚠️<br/>via VPC endpoint (RA-1)"]
    API -->|enqueue| SQS["SQS (ABB-5)"]
    SQS --> Worker["Batch workers<br/>ECS Fargate (ABB-5)"]
    Worker --> Textract
    Worker --> Engine
    API --> RDS["RDS PostgreSQL<br/>(ABB-6) results + jobs"]
    Worker --> RDS
    API -->|presigned, TTL| S3img["S3 transient images<br/>(ABB-7), lifecycle purge"]
    API --> CW["CloudWatch + OTel (ABB-11)"]
    Worker --> CW
    API --> SM["Secrets Manager (ABB-12)"]
```

## Key flow sequences

### Single verify — must fit the 5s budget (RA-2)

```mermaid
sequenceDiagram
    participant U as Agent
    participant API as API/BFF (ABB-8)
    participant O as OCR (ABB-2)
    participant E as Engine (ABB-3)
    U->>API: POST /api/verify (image + app data)
    API->>API: Zod validate, size guard, downscale
    API->>O: extract(image)  [hard timeout ~3s]
    O-->>API: text + confidence + style
    alt OCR over budget
        API-->>U: 504 OCR_TIMEOUT (fast fail, P1)
    else
        API->>E: verify(appData, extracted)  [<50ms, pure]
        E-->>API: VerificationResult (3-tier verdicts)
        API-->>U: 200 result (PASS/REVIEW/FAIL is data, not error)
    end
```

### Batch — async, exempt from 5s (RA-3)

```mermaid
sequenceDiagram
    participant U as Agent
    participant API as API/BFF
    participant Q as Queue (ABB-5)
    participant W as Worker pool
    participant DB as Result Store (ABB-6)
    U->>API: POST /api/batch (≤300 images + app data)
    API->>DB: insert batch_jobs + batch_items
    API->>Q: enqueue items
    API-->>U: 202 { batchId }
    loop bounded concurrency
        W->>DB: claim item (FOR UPDATE SKIP LOCKED)
        W->>W: OCR + verify
        W->>DB: write result, item → done/error
    end
    U->>API: GET /api/batch/:id (poll)
    API->>DB: derive progress (count FILTER)
    API-->>U: 200 { completed, failed, total }
```
