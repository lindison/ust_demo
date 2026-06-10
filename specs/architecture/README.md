# Architecture Repository — TTB Label Verification

**Framework:** TOGAF ADM, lightweight / artifact-first.
**Version:** v0.1 (2026-06-09) — initial baseline, pre-implementation.
**Audience:** engineers and TTB IT stakeholders. TOGAF terms are defined in
context; no jargon without a definition.

> This folder is the **enterprise architecture** view (TOGAF ADM phases). It
> complements — does not replace — the **engineering solution architecture** in
> [`../architecture.md`](../architecture.md), which holds the implementation-level
> decision records (A1–A5). Where this folder says "ABB," that file says "the
> component we'll build." Both are kept in sync; the decision log
> ([`07-risk-gap-and-decisions.md`](07-risk-gap-and-decisions.md)) maps the two
> registers together.

## What is this?

A standalone **prototype** that automates the mechanical part of TTB alcohol
label review: extracting fields from label artwork and verifying them against
the submitted application, surfacing only what needs human judgment. Full
problem statement and requirements (R1–R12): [`../00-product-requirements.md`](../00-product-requirements.md).

## ADM coverage

| Phase | Artifact(s) | File |
|-------|-------------|------|
| Preliminary + A (Vision) | Principles, stakeholder/concern matrix, scope, context | [`01-architecture-vision.md`](01-architecture-vision.md) |
| B (Business) | Capability map, value stream, operating model | [`02-business-architecture.md`](02-business-architecture.md) |
| C + D (App/Data/Tech) | **Architecture Building Blocks + Solution Building Blocks** | [`03-building-blocks.md`](03-building-blocks.md) |
| D (Technology) | **Suggested tech stack (to validate)**, local + AWS topology | [`04-technology-stack.md`](04-technology-stack.md) |
| — | **Reference Architectures (RAs)** | [`05-reference-architectures.md`](05-reference-architectures.md) |
| — | **SLIs / SLOs** | [`06-slis-slos.md`](06-slis-slos.md) |
| E/F + governance | Risk register, gap analysis, ADR log | [`07-risk-gap-and-decisions.md`](07-risk-gap-and-decisions.md) |

## Key terms (defined here so the artifacts can stay scannable)

| Term | Meaning in this repository |
|------|----------------------------|
| **ABB** — Architecture Building Block | A *capability*, vendor-neutral. "We need OCR that returns confidence + style." Stable across deployments. |
| **SBB** — Solution Building Block | A *concrete product* that realizes an ABB. "Amazon Textract." Changes by environment (local / AWS / Azure). |
| **RA** — Reference Architecture | A reusable, named pattern (problem → solution shape) we apply in more than one place. |
| **ADR** — Architecture Decision Record | One non-obvious decision: context, choice, what it was chosen over, consequence. |
| **SLI / SLO** | Service Level Indicator (the metric) / Objective (the target on that metric). |

## Deployment direction

Build **locally first** (Docker Compose parity), deploy the prototype to **AWS**.
The stakeholder's production environment is Azure/FedRAMP (R9), so AWS is the
prototype target and Azure is retained as a documented production alternative.
This shift is tracked as ADR-006 and rippled through the building blocks and gap
analysis.
