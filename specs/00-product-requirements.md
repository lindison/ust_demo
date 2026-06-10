# 00 — Product Requirements

## Problem

TTB reviews ~150,000 label applications/year with ~47 agents. Much of the work
is mechanical matching: does the artwork on the label match the data in the
application (brand, ABV, warning, etc.)? Agents are "drowning in routine stuff."
We're building a **standalone prototype** that automates the mechanical match
and surfaces only what needs human judgment.

We are **not** rebuilding COLA, not integrating with it, and not storing
sensitive data (see R10, R11).

## Requirements (traceability)

These IDs are referenced throughout the specs and the design journal.

| ID | Requirement | Priority | Acceptance signal |
|----|-------------|----------|-------------------|
| R1 | Compare extracted label fields against submitted application fields | Must | Each field gets a verdict; mismatches are visible |
| R2 | Single-label result returned in **p95 ≤ 5s** end-to-end | Must | Load test p95 under 5s on representative images |
| R3 | UX usable by non-technical, 50+ users with no training | Must | Unmoderated task success; ≤ 1 primary action per screen |
| R4 | Batch upload of up to ~300 labels with per-item results | Must | 300-item batch completes; partial failures isolated |
| R5 | Government warning verified for **exact wording AND typography** (uppercase + bold `GOVERNMENT WARNING:`) | Must | Title-case or reworded warnings flagged FAIL |
| R6 | Text fields fuzzy-matched; ambiguous → human review, never silent auto-reject | Must | "STONE'S THROW" vs "Stone's Throw" → PASS or NEEDS_REVIEW, not FAIL |
| R7 | Tolerate imperfect images (angle, glare, lighting) | Should (stretch) | Low-confidence OCR → NEEDS_REVIEW, not a crash |
| R8 | No dependency on outbound-blocked external ML APIs; OCR in-tenant | Must | Works with outbound internet to third-party ML disabled |
| R9 | Target Azure; prefer FedRAMP-authorized services | Should | Architecture maps to Azure-native services |
| R10 | Standalone; no COLA integration | Scope | Application data supplied as input payload |
| R11 | No durable storage of label images / application PII in prototype | Must | Images transient; results store no raw PII beyond retention window |
| R12 | Extract & verify TTB field set | Must | All fields below have an extraction + verdict path |

### Field set (R12)

| Field | Match strategy | Notes |
|-------|----------------|-------|
| Brand name | Fuzzy (normalized) | R6 applies |
| Class/type designation | Fuzzy (normalized) | e.g. "Kentucky Straight Bourbon Whiskey" |
| Alcohol content (ABV) | Numeric + tolerance | Parse "45% Alc./Vol. (90 Proof)"; cross-check proof = 2×ABV |
| Net contents | Unit-normalized numeric | "750 mL" |
| Bottler/producer name & address | Fuzzy (normalized) | |
| Country of origin | Fuzzy (normalized) | Required for imports; conditional |
| Government health warning | **Exact text + typography** | R5; see engine spec |

## Out of scope (prototype)

- COLA integration (R10)
- Durable PII/image retention, document-retention policy enforcement (R11)
- Real authn/authz + RBAC (stubbed at the boundary; see non-functional spec)
- Image de-warping / glare removal (R7 handled via confidence flagging only)
- Beverage-type-specific rule branching beyond the common field set

## Success criteria (prototype)

1. An agent uploads one label + its application data and gets a clear,
   field-by-field verdict in under 5 seconds (R2).
2. An obviously-equivalent brand-name variant is **not** auto-rejected (R6).
3. A government warning in title case or with altered wording is flagged (R5).
4. A 300-item batch runs to completion with per-item results and isolated
   failures (R4).
5. The whole thing is operable by someone who "just learned to video call"
   (R3) — no manual required.

## Non-goals that are explicitly *good enough*

Per the brief: "A working core application with clean code is preferred over
ambitious but incomplete features." We optimize R1–R6 hard, treat R7 as
best-effort, and document every trade-off in [`../design.md`](../design.md).
