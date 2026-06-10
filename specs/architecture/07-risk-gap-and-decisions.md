# Risk Register, Gap Analysis & Decision Log

> TOGAF Phases E/F + governance. This is where the architecture stays honest:
> what could go wrong, what's missing between today and the target, and the
> decisions (with what-they-were-chosen-over) behind it all.

## Gap Analysis (baseline → target)

"Gap" = a capability the target needs that the current state doesn't have.

| Gap | Capability gap | Severity | Closing action | Owner review |
|-----|----------------|----------|----------------|--------------|
| **G1** | **Textract exposes no bold/font-weight → R5(b) typography check unsupported on AWS** | **High** | Validation V1; fallback options: stroke-width heuristic on warning crop, `NEEDS_REVIEW`-on-undetermined (engine already supports), or Document Intelligence for the warning sub-check only | QA / AppSec |
| G2 | No real authn/authz (boundary stubbed) | Medium (prototype-accepted) | Drop in OIDC/Cognito at the `AuthContext` seam for production | AppSec |
| G3 | Match thresholds (0.95/0.80) are unvalidated guesses | Medium | Tune against a labeled corpus once real labels exist; thresholds are env-config | Data / QA |
| **G4** | Batch workers can starve interactive verify of DB/OCR capacity (R2 risk) | **High** | Bounded worker concurrency (config) + separate/reserved connection pool; validation V4 | SRE |
| G5 | FedRAMP: prototype on commercial AWS, not GovCloud/Azure Gov | Low (prototype-accepted) | Confirm GovCloud/Azure Gov service availability; production path only (V8) | TTB IT |
| G6 | Egress restriction (R8) is honored on AWS only if OCR/S3 go via VPC endpoints | Medium | PrivateLink/VPC endpoints (RA-1); verify no public-internet path | SRE / AppSec |
| G7 | In-process local queue loses jobs on crash | Low (resolved at data layer) | `SKIP LOCKED` + `claimed_at` reaper (DB review); SQS in AWS | — (closed) |

## Risk Register

| ID | Risk | Likelihood | Impact | Mitigation | Trace |
|----|------|:----------:|:------:|------------|-------|
| RK-1 | OCR too slow → blows the 5s SLO, repeats the prior-vendor failure | Med | High | Hard timeout (RA-2); SLO-2 alarm; in-region/in-VPC OCR | SLO-1/2 |
| RK-2 | False mismatches dumped into triage → agents distrust and abandon (Dave) | Med | High | Three-tier verdict (RA-4); explainable `reason` (SLO-7); threshold tuning (G3) | P2 |
| RK-3 | Warning bold check silently passes when it can't actually be checked (G1) | Med | High | Engine **never** silent-PASSes undetermined style → `NEEDS_REVIEW`; V1 gates the SBB | R5 |
| RK-4 | Batch saturates DB/OCR, breaking interactive R2 | Med | High | Bounded concurrency; reserved pool; V4 | G4 |
| RK-5 | Scope creep into COLA integration / records management | Med | Med | Explicit out-of-scope (Phase A); R10/R11 boundaries | scope |
| RK-6 | UI too complex for 50+/untrained users → low adoption | Low | High | One-action screens, three states, axe gate (SLO-10/11) | R3 |
| RK-7 | Prototype mistaken for an approval-decision system | Med | Med | P2 stated in vision; "advise not decide" in UI copy | P2 |
| RK-8 | Cost of Textract at 150k/yr surprises leadership | Low | Med | Cost envelope validation (V7) before commitment | sponsor |

## Decision Log (unified register)

The engineering ADRs live in [`../architecture.md`](../architecture.md) as A1–A5;
the enterprise/deployment ADRs are ADR-006+. One register, two homes — mapped here.

| ID | Decision | Status | Home |
|----|----------|--------|------|
| A1 / ADR-001 | OCR in-tenant, behind a swappable `OcrAdapter` | Accepted | `../architecture.md` |
| A2 / ADR-002 | Sync single-verify; async batch (+ crash-recovery claiming) | Accepted | `../architecture.md` |
| A3 / ADR-003 | Verification engine is pure & OCR-agnostic | Accepted | `../architecture.md` |
| A4 / ADR-004 | Store results, not artifacts (transient data) | Accepted | `../architecture.md` |
| A5 / ADR-005 | PostgreSQL (over SQLite/Dynamo) | Accepted | `../architecture.md` |
| **ADR-006** | **Deploy prototype to AWS (over Azure)** | Accepted | below |
| **ADR-007** | **Keep OCR/S3 traffic in-VPC via PrivateLink** | Accepted | below |
| **ADR-008** | **Local-first dev with Docker Compose parity** | Accepted | below |

---

### ADR-006 — Deploy the prototype to AWS

**Context:** Team direction is to build locally and deploy to AWS. The
stakeholder's production environment is Azure/FedRAMP (R9), but the prototype
target is now AWS.

**Decision:** Deploy the prototype on commercial AWS (ECS Fargate, RDS, S3, SQS,
Textract). Retain Azure as the documented production-alternative SBB set.

**Chosen over:** Azure (the original A1 default) — set aside as the *prototype*
target per team direction, kept as the production path; and bare EC2/k8s — too
much undifferentiated ops for a prototype (P8).

**Consequence:** Primary OCR SBB becomes Textract, which opens **Gap G1** (no
bold/style → R5(b)). The `OcrAdapter` seam (A1/P5) keeps this contained to one
block, and the engine's `NEEDS_REVIEW`-on-undetermined behavior is the safety
net. V1 gates whether Textract can stay the warning-check SBB or whether the
warning sub-check stays on Document Intelligence.

### ADR-007 — OCR and object storage reached via in-VPC endpoints

**Context:** R8 forbids public egress to ML endpoints. Even on AWS we should not
depend on a public-internet path to Textract/S3.

**Decision:** Reach Textract and S3 through VPC Interface/Gateway Endpoints
(PrivateLink). No public-internet ML calls in any code path.

**Chosen over:** NAT-gateway egress to public service endpoints — simpler but
violates the spirit of R8 and wouldn't transfer to the egress-restricted TTB
network.

**Consequence:** Small endpoint cost/setup (RA-1); the production network
constraint (R8) becomes satisfiable without re-architecting.

### ADR-008 — Local-first development with Docker Compose parity

**Context:** "Build locally first." Dev must mirror AWS closely enough that
"works on my machine" means "works in AWS."

**Decision:** Docker Compose runs Postgres, MinIO (≈S3 with TTL), and a Tesseract
sidecar (≈Textract behind `OcrAdapter`). All env differences in config (12-factor,
RA-6).

**Chosen over:** kind/k8s locally — gold-plating for a prototype (P8);
cloud-only dev — slow loop and needs connectivity to the egress-restricted target.

**Consequence:** Fast local loop; the local→AWS move is config, not a rewrite.
Cost: adapter-conformance tests so the Tesseract and Textract paths stay
behaviorally aligned (especially around G1).

---

## SRE / QA / NIST review additions (2026-06-09)

### New gaps

| Gap | Capability gap | Severity | Closing action | Owner |
|-----|----------------|----------|----------------|-------|
| **G8** | Deployed prototype exposes an unauthenticated upload/batch endpoint = info-disclosure + DoS/cost amplifier | **High (deploy-gate)** | Network-restrict (ALB+WAF/allowlist or Cognito) + rate limit + per-client batch quota `[AC-3][IA-2][SC-7][SC-5]` | AppSec |
| **G9** | Untrusted image processing in-process (no sandbox, validation = size only) | High (deploy-gate) | Dimension/content-sniff/decompression-bomb checks + sandbox OCR least-privilege `[SI-10][AC-6]` | AppSec |
| G10 | No supply-chain scanning of OCR/image deps | Med | SCA + SBOM + pinned versions in CI `[SR-3][SR-11]` | AppSec / QA |
| G11 | SLOs not baselined; no saturation/traffic SLIs | Med | Load tests V2/V4 baseline; add SLO-12–15 (done in `06-slis-slos.md`) | SRE |
| G12 | Local OCR vs AWS OCR behavioral parity unproven | High | Adapter-conformance test suite (Testing Charter) | QA |

### New risks

| ID | Risk | L | I | Mitigation |
|----|------|:-:|:-:|------------|
| RK-9 | Open endpoint abused for cost/DoS or PII exfil | High | High | G8 controls; the egress-restricted prod network (R8) further limits this |
| RK-10 | Malicious image exploits OCR lib | Med | High | G9 sandbox + validation; SCA (G10) |
| RK-11 | PII (producer name/address) unencrypted at rest/in transit | Med | High | TLS 1.2+ `[SC-8]` + KMS at rest `[SC-28]` (S3 + RDS) |
| RK-12 | Batch saturates shared OCR/DB capacity, breaching SLO-1 | Med | High | Reserved interactive capacity; SLO-12/13 saturation alarms; Mixed-Peak load test |

### ADR-009 — The deployed prototype is access-restricted, not public

**Context:** NIST review (S1) rated an unauthenticated, internet-reachable
upload+batch endpoint as Critical — both info-disclosure (PII in images/results)
and a cost/DoS amplifier (each of 300 files triggers paid OCR).

**Decision:** The deployed prototype is **not** exposed openly. Access is
network-restricted (ALB + WAF/IP allowlist, or Cognito) and rate-limited, with
per-client batch quotas. The stubbed auth (engineering ADR) continues to *model*
identity in code; it does not *authorize* a public endpoint.

**Chosen over:** "it's just a prototype, leave it open" — rejected; the endpoint
processes uploads and incurs cost, so openness is a real, cheap-to-close risk.
Full RBAC/OIDC — deferred to production (G2), disproportionate for the prototype.

**Consequence:** A small amount of edge config (WAF/allowlist + rate limiter)
before deploy; residual risk drops from High to Low–Medium. Honors Zero Trust
"verify explicitly" (SP 800-207) without building the full production IAM stack.

### ADR-010 — Compute platform is Kubernetes (self-managed), in-cluster for dev

**Context:** A self-managed Kubernetes cluster is available. This supersedes the
ECS-Fargate compute choice implied by ADR-006 (AWS remains relevant only if the
cluster is EKS; here it is self-managed / on-prem, which also best matches the
egress-restricted TTB production network).

**Decision:** Run as **Kubernetes Deployments**, not VMs or serverless. For
**development**, everything runs in-cluster on the local `kubectl` context:
API + workers as Deployments, Tesseract OCR as an in-cluster Deployment
(satisfies RA-1 zero-egress natively — no PrivateLink needed), CloudNativePG for
Postgres, MinIO for transient objects.

**Chosen over:** VMs (hand-rolled scaling/health/rollout/sandbox — pure toil for a
containerized 12-factor app); serverless for the interactive path (cold starts
threaten R2's 5s budget — only batch workers scale-to-zero via KEDA).

**Consequence:** Cheap because of RA-6 (adapters + 12-factor): local → cluster is
a deploy change, not a rewrite. K8s primitives directly close open gates —
separate Deployments + ResourceQuota/node-pool (G4), Ingress+WAF+rate-limit (G8),
OCR pod with restrictive SecurityContext + deny-egress NetworkPolicy (G9),
NetworkPolicies for zero-trust segmentation `[SC-7]`. **Setup gap (tracked):** the
dev workstation currently lacks `kubectl`/a container runtime/a reachable cluster
— must be provisioned before the first deploy; does not block engine development.

## What this architecture explicitly does NOT solve (re-stated)

COLA integration (R10); production authn/authz & RBAC (G2); FedRAMP ATO (G5);
records-retention policy (RA-5 covers only transient prototype data); image
de-warping (R7 → confidence-routing only). These are real and deferred, not
overlooked.

## Open items handed to the next reviewers

| Item | Best-suited reviewer role |
|------|---------------------------|
| G4 pool/OCR contention, RK-4, batch concurrency tuning | `review_roles/sre_engineer.md` |
| G1 bold-detection fallback, V1 design, RK-3 | `review_roles/qa_test_engineer.md` |
| G2/G6 auth boundary + egress, secret handling | `review_roles/appsec` (prompts/appsec-engineer.md) |
| Frontend simplicity vs SLO-10/11 | `review_roles/frontend_reviewer.md` |

Per the process, each resolution lands in the relevant artifact + a dated entry
in [`../../design.md`](../../design.md).
