# Specs — TTB Label Verification Prototype

These specs define **what** we're building. For **how the decisions were made**,
see the [design journal](../design.md). For requirement IDs (R1–R12), see
[`00-product-requirements.md`](00-product-requirements.md).

Read in order:

1. [`00-product-requirements.md`](00-product-requirements.md) — scope, requirements, what "done" means
2. [`01-data-model.md`](01-data-model.md) — types, schema, persistence boundaries
3. [`02-api-contract.md`](02-api-contract.md) — REST endpoints and response envelopes
4. [`03-verification-engine.md`](03-verification-engine.md) — the matching/warning logic (the core)
5. [`04-frontend-ux.md`](04-frontend-ux.md) — UI, the three states, batch flow
6. [`05-testing-strategy.md`](05-testing-strategy.md) — test pyramid, fixtures, coverage rules
7. [`06-non-functional.md`](06-non-functional.md) — latency, security, deployment
8. [`architecture.md`](architecture.md) — system architecture + decision records

**Status:** Draft v0.1 — pre-implementation. These are specs for review, not
code. Nothing here is built yet.

## Stack (defaults; see architecture.md for rationale)

| Layer | Choice |
|---|---|
| Language | TypeScript (strict) |
| Frontend | React + Vite + Tailwind, React Query (server state) + Zustand (client state) |
| Backend | Node.js + Fastify, Zod validation |
| OCR | Azure AI Document Intelligence (in-tenant) → Tesseract fallback adapter |
| Datastore | PostgreSQL (results/metadata only; **no durable image/PII storage**) |
| Batch | In-process queue (BullMQ-style) for the prototype |
| Testing | Vitest (unit/integration) + Playwright (e2e) |
