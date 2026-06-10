# 03 — Verification Engine (the core)

> This is the heart of the product. It's where R5 (exact warning) and R6 (fuzzy
> judgment) become code. Everything here is **pure, deterministic, and
> unit-testable** — no I/O, no OCR calls, no DB. It takes `ApplicationData` +
> `ExtractedField[]` and returns a `VerificationResult`. OCR is upstream; the
> engine never knows or cares which OCR produced the input.

## Pipeline

```
image ─▶ [OCR adapter] ─▶ ExtractedField[] ─▶ [Engine] ─▶ VerificationResult
         (I/O, swappable)   (with confidence,    (pure)
                             style, polygon)
```

The engine runs per-field matchers, each returning a `FieldResult`, then
computes an `overallVerdict`. Target runtime: **< 50ms** (it's string work; the
5s budget is almost entirely OCR — see latency budget).

## The three-tier verdict (R6 — the central decision)

Every field resolves to `PASS` / `NEEDS_REVIEW` / `FAIL`. Never a boolean.

- **PASS** — confidently equivalent. Auto-clearable.
- **NEEDS_REVIEW** — ambiguous, or OCR confidence low (R7). *A human looks.*
- **FAIL** — confidently different / missing.

Dave's "STONE'S THROW" vs "Stone's Throw" (R6) must land in **PASS** after
normalization — it is the same thing. A genuine typo ("Stone's Throwe") lands in
**NEEDS_REVIEW**. A different brand entirely lands in **FAIL**. Getting these
three buckets right is the product.

## Text normalization (shared by all fuzzy fields)

Applied to both `expected` and `found` before comparison:

1. Unicode NFKC normalize (collapse fancy quotes, ligatures).
2. Lowercase.
3. Trim + collapse internal whitespace.
4. Strip/normalize punctuation that doesn't carry meaning (apostrophes, periods
   in abbreviations) — tracked as a configurable rule set.

After normalization, `STONE'S THROW` and `Stone's Throw` are byte-identical →
similarity 1.0 → **PASS**.

## Fuzzy matcher (brand, class/type, producer, origin — R6)

Similarity = token-sort ratio combined with Jaro–Winkler, both on normalized
text, taking the max. (Token-sort handles word reordering in
addresses/class-type; Jaro–Winkler handles single-character typos and prefixes.)

| Condition | Verdict |
|-----------|---------|
| similarity ≥ `PASS_THRESHOLD` (default 0.95) | `PASS` |
| `REVIEW_THRESHOLD` (default 0.80) ≤ similarity < 0.95 | `NEEDS_REVIEW` |
| similarity < 0.80 | `FAIL` |
| `found == null` (not located on label) | `FAIL` |
| OCR `confidence < CONF_FLOOR` (default 0.60) | downgrade to `NEEDS_REVIEW` (R7) |

Thresholds are **config/env**, not hardcoded — they'll be tuned against real
data, and tuning shouldn't require a deploy. Each result carries `score` and a
`reason` ("normalized match 0.97 ≥ 0.95") so an agent (and a reviewer) can see
*why* (R3 trust).

> The confidence-floor downgrade is how R7 (bad images) is handled in the
> prototype: we don't de-warp the image, we route uncertainty to a human.

## ABV / alcohol content matcher (numeric)

1. Parse `45% Alc./Vol. (90 Proof)` → `{ abv: 45, proof: 90 }` via a tolerant
   regex (handles `% ABV`, `Alc/Vol`, `ALC. BY VOL.`, etc.).
2. `PASS` if `|labelAbv − appAbv| ≤ ABV_TOLERANCE` (default 0.0 for spirits;
   wine/beer may carry a legal tolerance — configurable per beverage type).
3. **Cross-check:** if proof present, verify `proof ≈ 2 × abv`; mismatch →
   `NEEDS_REVIEW` (internal inconsistency a human should see).
4. Unparseable label ABV → `NEEDS_REVIEW`, not crash.

## Net contents matcher (unit-normalized)

Parse value + unit, convert to a canonical base (mL), compare with small
tolerance. `750 mL` == `0.75 L`. Unit missing/ambiguous → `NEEDS_REVIEW`.

## Government warning matcher (R5 — exact text + typography)

This is the highest-stakes check and the only one with **two** sub-verdicts that
combine.

**Canonical text** (27 CFR §16.21) is stored as a constant. The matcher:

1. **Locate** the warning block on the label (OCR text + position heuristics).
   Not found → `FAIL` ("government warning not detected").
2. **Text check (a):** normalize whitespace/case *only for locating*, then
   compare the located text against canonical wording. Wording differs (reworded,
   abbreviated, paraphrased) → `FAIL` with a diff in `reason`. Jenny's example
   of "creative" warnings dies here.
3. **Typography check (b):** the literal prefix `GOVERNMENT WARNING:` must be
   **uppercase AND bold**. Uses the OCR `styles` span (this is *why* the OCR must
   return style info — see architecture A1).
   - Title-case (`Government Warning`) → `FAIL` (Jenny caught exactly this).
   - Correct wording but not bold → `FAIL` (regulation requires bold).
   - Style data unavailable (OCR couldn't determine bold) → `NEEDS_REVIEW`,
     never silent `PASS` — we don't auto-clear a typography check we couldn't
     actually perform.

| Sub-check a (wording) | Sub-check b (typography) | Field verdict |
|---|---|---|
| match | uppercase + bold | `PASS` |
| match | wrong case / not bold | `FAIL` |
| match | style undetermined | `NEEDS_REVIEW` |
| mismatch | — | `FAIL` |
| not located | — | `FAIL` |

> Why warning is exact while brand is fuzzy: brand variants are *the same legal
> entity* (R6 judgment). The warning is a *statutory string* — there is exactly
> one correct form, and "close" is non-compliant by law. Different problems,
> different matchers. (Reviewers: this asymmetry is intentional.)

## Overall verdict

```
if any field FAIL            -> overall FAIL
else if any NEEDS_REVIEW     -> overall NEEDS_REVIEW
else                         -> overall PASS
```

Worst-of, with the warning field weighted such that a warning `FAIL` can never
be masked. Rationale: the warning is mandatory on every product (R12); a missing
or non-compliant warning is dispositive regardless of other fields.

## Image quality (R7)

The engine does not process pixels. It consumes OCR `confidence` and routes
low-confidence fields to `NEEDS_REVIEW`, and emits a top-level
`warnings: ["low image confidence on N fields"]`. De-warping/glare removal is a
documented stretch goal, not in the prototype.

## Determinism & testability

Pure functions, no clock/random/I/O inside the engine (timings are injected).
This makes the matrix in [`05-testing-strategy.md`](05-testing-strategy.md)
exhaustively testable without OCR or a DB — which is the point of isolating it.
