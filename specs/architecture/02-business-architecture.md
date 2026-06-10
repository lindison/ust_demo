# Phase B — Business Architecture

> Technology decisions without business context are guesses (P8). This phase
> establishes *what the business does* before the building blocks say *how*.

## Business Capability Map

The capabilities the system must provide, independent of technology. Each maps
to ABBs in [`03-building-blocks.md`](03-building-blocks.md).

```mermaid
graph TD
    subgraph Core["Core: Label Compliance Verification"]
        C1["Label Intake<br/>(single + batch)"]
        C2["Field Extraction<br/>(read the artwork)"]
        C3["Field Verification<br/>(match vs application)"]
        C4["Exception Triage<br/>(human judgment)"]
        C5["Result Reporting<br/>(verdict + evidence)"]
    end
    subgraph Supporting["Supporting"]
        S1["Batch Orchestration"]
        S2["Compliance Rules<br/>(canonical warning, thresholds)"]
        S3["Audit & Observability"]
        S4["Data Lifecycle<br/>(retention / purge)"]
    end
    C1 --> C2 --> C3 --> C4 --> C5
    S1 -.-> C1
    S2 -.-> C3
    S3 -.-> C5
    S4 -.-> C5
```

| Capability | Description | Today (manual) | Target (this system) |
|------------|-------------|----------------|----------------------|
| C1 Label Intake | Receive label image + application data | Agent opens COLA, pulls artwork | Upload one or a batch (R1, R4) |
| C2 Field Extraction | Read fields off the artwork | Agent reads "with my eyes" (Jenny) | OCR with confidence + style (R12, R5) |
| C3 Field Verification | Compare label vs application | Agent eyeballs match | Deterministic three-tier engine (R1, R6) |
| C4 Exception Triage | Decide the ambiguous cases | All cases manual | Only `NEEDS_REVIEW`/`FAIL` surface (P2) |
| C5 Result Reporting | Record the outcome | Printed checklist (Jenny) | Field-by-field verdict + evidence |
| S1 Batch Orchestration | Process bulk submissions | "One at a time" (Janet) | Worker pool + progress (R4) |
| S2 Compliance Rules | Hold the canonical warning + thresholds | In agents' heads / printed | Config + constants (R5) |
| S3 Audit & Observability | Know what happened and how fast | None | Structured logs + latency telemetry (R2) |
| S4 Data Lifecycle | Don't hoard sensitive data | N/A | Transient images, swept results (R11) |

## Value Stream — single label review

Where time is spent today vs. where the system intervenes. The 5-second budget
(R2) lives entirely in C2→C3.

```mermaid
graph LR
    A["Application<br/>received"] --> B["Label image<br/>captured"]
    B --> C["Extract<br/>fields (C2)"]
    C --> D["Verify vs<br/>application (C3)"]
    D --> E{"All<br/>PASS?"}
    E -->|yes| F["Auto-cleared<br/>(agent confirms)"]
    E -->|review / fail| G["Human triage (C4)<br/>with evidence"]
    F --> H["Decision recorded (C5)"]
    G --> H
```

**The business value is in the `E → F` edge:** every label that auto-clears is
work the agent didn't do by hand. The `E → G` edge is where the tool *earns
trust* — if it dumps false mismatches into triage, Dave stops using it (P2).

## Operating Model — who runs it, who gets paged

The persona's rule: never ship architecture without the operational model.

| Concern | Prototype | Production (future, TTB) |
|---------|-----------|--------------------------|
| Who operates it | The build team | TTB IT (Marcus's group) |
| On-call | None; CloudWatch alarms → team email | TTB IT on-call under FedRAMP ops |
| Environment | Commercial AWS (single account) | AWS GovCloud or Azure Gov (FedRAMP) |
| Data classification | No sensitive data stored (R11) | PII handling + records retention policy |
| Change management | PRs + this repository | TTB ATO / change board |
| SLO ownership | Build team (see [`06-slis-slos.md`](06-slis-slos.md)) | TTB service owner |

This boundary matters: the prototype is deliberately operable by a small team
with no 24/7 rotation (P8). Production hand-off is a known, deferred transition —
not a surprise.
