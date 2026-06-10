# 04 — Frontend / UX

> Pass 4 of 4 (UI). The binding constraint here is **R3**: usable by Sarah's
> 73-year-old mother and by Dave, who prints his emails. Half the team is 50+.
> "Clean, obvious, no hunting for buttons." This is a hard requirement, not a
> nicety — the last vendor's tool failed partly on usability.

## UX principles (derived from R3)

1. **One primary action per screen.** Never make the user choose between two
   equally-prominent buttons.
2. **Plain language, no jargon.** "Check this label," not "Initiate
   verification job." No verdict shown as a raw enum — `NEEDS_REVIEW` renders as
   "Needs a look."
3. **Big targets, high contrast, large type.** WCAG 2.1 AA minimum; default font
   scale up. Works at 200% browser zoom.
4. **Status is always obvious.** A 73-year-old should never wonder "is it
   working?" — explicit loading, progress, and result states.
5. **Color is never the only signal.** PASS/REVIEW/FAIL each pair an icon + word
   + color (color-blind safe; ~8% of older men).
6. **No dead ends.** Every error screen has a "try again" path.

## Screens

```
/                 Home — choose: "Check one label" | "Check a batch"
/check            Single check (R1, R2)
/check/:id        Single result
/batch            Batch upload (R4)
/batch/:id        Batch progress + results
```

Two top-level choices only. That's the whole app.

### Single check (`/check`) — R1, R2

1. Drop or pick **one image**.
2. Enter (or paste) the **application data** — brand, ABV, etc. Pre-fillable;
   for the prototype, a simple form with the R12 fields.
3. One big button: **Check this label**.
4. Spinner with honest copy ("Reading the label…") — must resolve within the 5s
   budget (R2); if it 504s, show "That took too long — try again" with retry.

### Single result (`/check/:id`) — the payoff screen

A field-by-field list. Each row:

```
✓  Brand name        Matches            "OLD TOM DISTILLERY"
!  Class/type        Needs a look       label: "Bourbon"  app: "Kentucky Straight Bourbon Whiskey"
✗  Government warning Problem found      Not in all caps / bold
```

- Top banner: overall verdict in plain words ("Looks good" / "Needs a look" /
  "Problems found").
- Each `NEEDS_REVIEW`/`FAIL` row expands to show the `reason` and, where
  available, a crop of the label region (`boundingPolygon`) so the agent sees
  *exactly* what the machine saw — supports Dave's "you need judgment" point.
- The human always makes the final call; the tool advises, it does not decide.

### Batch (`/batch`, `/batch/:id`) — R4

- Upload many images + a data file (CSV/JSON), index-aligned.
- `POST /api/batch` → immediate `202` → navigate to `/batch/:id`.
- Progress: "47 of 300 done" with a bar (React Query polls
  `GET /api/batch/:id`). Batch does **not** block on the 5s budget.
- Results table groups by verdict, **FAIL and NEEDS_REVIEW first** — the agent's
  job is the exceptions, not the passes. One click into any row opens its single
  result. Failed items show their error inline and are retryable individually
  (R4: isolated failures).

## The three states (non-negotiable — team rule)

Every data-dependent component ships **loading, error, and empty**. A component
without all three is not finished.

| Component | Loading | Error | Empty |
|-----------|---------|-------|-------|
| Single result | "Reading the label…" spinner | "Couldn't read this image — try a clearer photo" + retry | n/a (always has a result) |
| Batch progress | progress bar + counts | "Batch failed to start" + retry | "No items yet" |
| Batch results | skeleton rows | per-item error inline | "Nothing to review — all clear" |

## State management

- **Server state:** React Query (the result, the batch status). Polling for
  batch; single-shot for verify.
- **Client/UI state:** Zustand (form values, which rows are expanded).
- **No business logic in components.** Verdict computation is server-side
  (engine). Components render `FieldResult[]`; they never re-derive verdicts.
- **No auth tokens in localStorage or React state** — see non-functional spec
  (httpOnly cookies when real auth lands).

## Accessibility specifics (R3)

- Keyboard-navigable end to end; visible focus rings.
- Every control has a real `<label>`; the dropzone has a plain file-input
  fallback (no drag-drop-only).
- Live region announces state changes ("Done. Looks good.") for screen readers.
- Respect `prefers-reduced-motion`.

## Performance (R2 on the client side)

- Client-side downscale/compress the image before upload — a 12MP phone photo
  doesn't need to ship full-res to hit the OCR budget; smaller upload = less of
  the 5s spent on transfer.
- Code-split batch from single-check.
- No layout-shift on result render (reserve space) — jarring for the target
  user.
