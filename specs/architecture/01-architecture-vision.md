# Phase Preliminary + A — Architecture Vision

## Architecture Principles

Every downstream decision traces to one of these. They are derived from the
discovery interviews (README) and the requirements (R1–R12), not invented.

| # | Principle | Statement | Traces to |
|---|-----------|-----------|-----------|
| P1 | **Adoption is the metric** | If it isn't faster than doing it by eye, it's shelfware. Speed and simplicity are functional requirements, not polish. | R2, R3; prior-vendor failure |
| P2 | **Advise, never decide** | The agent makes the final call. The system routes work and shows evidence; it does not auto-reject. | R6 (Dave) |
| P3 | **Exact where the law is exact, fuzzy where identity is fuzzy** | Statutory strings (the warning) are matched exactly; identity fields (brand) are matched by meaning. | R5, R6 |
| P4 | **Stay inside the trust boundary** | No dependency on outbound third-party ML endpoints. OCR runs where the firewall allows. | R8 (Marcus) |
| P5 | **Portability through adapters** | External capabilities (OCR, storage, queue) sit behind interfaces so the provider is a config swap, not a rewrite. | A1; local→AWS→Azure |
| P6 | **Store decisions, not artifacts** | Persist verification results, not label images or PII. Minimize data gravity and compliance surface. | R11 |
| P7 | **Simplicity is the feature** | One primary action per screen; plain language; usable untrained by a 73-year-old. | R3 (Sarah) |
| P8 | **Prototype-appropriate** | No gold-plating. Build the shape of the production-correct design; defer production machinery explicitly. | brief |

## Stakeholder & Concern Matrix

Sourced from the discovery interviews — no new elicitation needed; the concerns
are on record.

| Stakeholder | Role | Primary concern | Architecture response | Principle |
|-------------|------|-----------------|------------------------|-----------|
| **Sarah Chen** | Deputy Director, Label Compliance | Speed (≤5s) and a tool her whole team will actually use | Latency budget + hard OCR timeout (RA-2); radically simple UI | P1, P7 |
| **Dave Morrison** | Senior agent (28 yrs), skeptic | "You need judgment" — don't make my job harder | Three-tier verdict; human-in-the-loop triage (RA-4); evidence crops | P2 |
| **Jenny Park** | Junior agent | Warning must be exact — caps, bold, wording | Two-part warning check; OCR must return style (ABB-2) | P3 |
| **Marcus Williams** | IT / SysAdmin | Firewall blocks external ML; PII/FedRAMP; runs it eventually | In-tenant OCR (RA-1, VPC PrivateLink); transient data (RA-5) | P4, P6 |
| **Janet (Seattle)** | Agent, batch advocate | Big importers dump 200–300 labels at once | Async batch with worker pool (RA-3) | P1 |
| **TTB Leadership** | Sponsor | ROI; informs future procurement; not a COLA rebuild | Standalone POC; cost envelope in tech-stack validation | P8 |
| **The next developer** | Maintainer | Will I understand and safely change this? | Pure engine, adapters, ADRs, this repository | P5, P8 |

## Scope

**In scope (prototype):** single-label verify (R1, R2); batch verify (R4); the
TTB field set (R12); exact warning check (R5); fuzzy identity matching with
human triage (R6); transient data (R11); local build + AWS deployment.

**Explicitly out of scope:** COLA integration (R10); durable PII/image retention
& records-management; real authn/authz + RBAC (boundary stubbed); image
de-warping/glare correction (R7 handled by confidence-routing only);
beverage-type rule branching beyond the common field set; FedRAMP authorization
(prototype runs on commercial AWS).

## Architecture Vision — context (C4 Level 1)

```mermaid
graph LR
    Agent["TTB Compliance Agent<br/>(Sarah's team — 50+, low-tech)"]
    subgraph System["Label Verification Prototype"]
        App["Verify a label / batch<br/>→ field-by-field verdict"]
    end
    AppData["Application data<br/>(supplied, not from COLA — R10)"]
    OCR["In-tenant OCR<br/>(no public egress — R8)"]

    Agent -->|uploads label + app data| App
    App -->|extract| OCR
    OCR -->|text + confidence + style| App
    AppData -.->|verify against| App
    App -->|verdicts + evidence| Agent
    Agent -->|final decision| App
```

**Vision statement:** *Give an agent a clear, trustworthy, field-by-field verdict
on a label in under five seconds — clearing the routine matches automatically and
routing only genuine ambiguity to human judgment — without sending any data
outside the trust boundary.*

## Out-of-scope made visible (gap-prevention)

The single most likely misread of this prototype is "it decides approvals." It
does **not** (P2). It produces a *recommendation* per field; the agent decides.
This is stated here in Phase A so it cannot be lost downstream.
