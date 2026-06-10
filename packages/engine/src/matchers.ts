/**
 * Per-field matchers. Each is pure and returns a FieldResult with a populated
 * `reason` (SLO-7 invariant: every verdict explains itself). The three-tier
 * verdict (R6) lives here.
 */
import type {
  AlcoholContent,
  ExtractedField,
  FieldResult,
  NetContents,
  Verdict,
  VerifiableField,
} from '@ust/shared-types';
import { normalize } from './normalize';
import { similarity } from './similarity';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';
import { CANONICAL_WARNING } from './warning-text';

/** Map a similarity score to a verdict. Pure boundary logic — tested at the edges. */
export function classifyScore(score: number, t: Thresholds = DEFAULT_THRESHOLDS): Verdict {
  if (score >= t.pass) return 'PASS';
  if (score >= t.review) return 'NEEDS_REVIEW';
  return 'FAIL';
}

function notLocated(field: VerifiableField, expected: string): FieldResult {
  return { field, verdict: 'FAIL', expected, found: null, reason: `${field} was not located on the label` };
}

/** Fuzzy identity matcher (brand, class/type, producer, origin). R6 + R7. */
export function fuzzyMatch(
  field: VerifiableField,
  expected: string,
  extracted: ExtractedField | null,
  t: Thresholds = DEFAULT_THRESHOLDS,
): FieldResult {
  if (!extracted || extracted.rawText.trim() === '') return notLocated(field, expected);

  const found = extracted.rawText;
  // Low OCR confidence: we are not sure what we read, so a human decides (R7).
  if (extracted.confidence < t.confFloor) {
    return {
      field,
      verdict: 'NEEDS_REVIEW',
      expected,
      found,
      reason: `OCR confidence ${extracted.confidence.toFixed(2)} is below the floor ${t.confFloor.toFixed(2)} — routing to human review`,
      evidence: extracted,
    };
  }

  const score = similarity(normalize(expected), normalize(found));
  return {
    field,
    verdict: classifyScore(score, t),
    expected,
    found,
    score,
    reason: `normalized similarity ${score.toFixed(2)} (PASS ≥ ${t.pass}, REVIEW ≥ ${t.review})`,
    evidence: extracted,
  };
}

const ABV_RE = /(\d+(?:\.\d+)?)\s*%/;
const PROOF_RE = /(\d+(?:\.\d+)?)\s*proof/i;

export function parseAbv(text: string): { abv?: number; proof?: number } {
  const out: { abv?: number; proof?: number } = {};
  const abvM = ABV_RE.exec(text);
  const proofM = PROOF_RE.exec(text);
  if (abvM) out.abv = parseFloat(abvM[1]);
  if (proofM) out.proof = parseFloat(proofM[1]);
  return out;
}

/** Numeric ABV matcher with proof cross-check (spec 03). */
export function abvMatch(
  expected: AlcoholContent,
  extracted: ExtractedField | null,
  t: Thresholds = DEFAULT_THRESHOLDS,
): FieldResult {
  const field: VerifiableField = 'alcoholContent';
  const expectedStr = `${expected.abvPercent}% ABV${expected.proof !== undefined ? ` (${expected.proof} proof)` : ''}`;
  if (!extracted || extracted.rawText.trim() === '') return notLocated(field, expectedStr);

  const found = extracted.rawText;
  const { abv, proof } = parseAbv(found);
  if (abv === undefined) {
    return { field, verdict: 'NEEDS_REVIEW', expected: expectedStr, found, reason: `could not parse an ABV value from "${found}" — needs human review`, evidence: extracted };
  }
  if (Math.abs(abv - expected.abvPercent) > t.abvTolerance) {
    return { field, verdict: 'FAIL', expected: expectedStr, found, reason: `label ABV ${abv}% differs from application ${expected.abvPercent}% (tolerance ${t.abvTolerance})`, evidence: extracted };
  }
  if (proof !== undefined && Math.abs(proof - 2 * abv) > t.proofTolerance) {
    return { field, verdict: 'NEEDS_REVIEW', expected: expectedStr, found, reason: `internal inconsistency: ${proof} proof ≠ 2 × ${abv}% ABV`, evidence: extracted };
  }
  return { field, verdict: 'PASS', expected: expectedStr, found, reason: `ABV ${abv}% matches the application within tolerance`, evidence: extracted };
}

const UNIT_TO_ML: Record<string, number> = { ml: 1, l: 1000, floz: 29.5735 };
const NET_RE = /(\d+(?:\.\d+)?)\s*(ml|l|fl\s*oz|floz)\b/i;

function unitKey(unit: string): string {
  return unit.toLowerCase().replace(/\s+/g, '');
}

export function parseNetContents(text: string): { ml?: number } {
  const m = NET_RE.exec(text);
  if (!m) return {};
  const factor = UNIT_TO_ML[unitKey(m[2])];
  if (factor === undefined) return {};
  return { ml: parseFloat(m[1]) * factor };
}

/** Net contents matcher, unit-normalized to mL. */
export function netContentsMatch(
  expected: NetContents,
  extracted: ExtractedField | null,
  t: Thresholds = DEFAULT_THRESHOLDS,
): FieldResult {
  const field: VerifiableField = 'netContents';
  const expectedStr = `${expected.value} ${expected.unit}`;
  if (!extracted || extracted.rawText.trim() === '') return notLocated(field, expectedStr);

  const found = extracted.rawText;
  const { ml } = parseNetContents(found);
  if (ml === undefined) {
    return { field, verdict: 'NEEDS_REVIEW', expected: expectedStr, found, reason: `could not parse net contents from "${found}" — needs human review`, evidence: extracted };
  }
  const expectedMl = expected.value * (UNIT_TO_ML[unitKey(expected.unit)] ?? 1);
  if (Math.abs(ml - expectedMl) > t.netContentsToleranceMl) {
    return { field, verdict: 'FAIL', expected: expectedStr, found, reason: `label ${ml} mL differs from application ${expectedMl} mL`, evidence: extracted };
  }
  return { field, verdict: 'PASS', expected: expectedStr, found, reason: `net contents match (${expectedMl} mL)`, evidence: extracted };
}

/**
 * Government warning matcher (R5). TWO checks that combine:
 *   (a) wording — case/punct/whitespace-insensitive equality vs the statutory text
 *   (b) typography — the prefix must be UPPERCASE and BOLD (27 CFR § 16.21)
 * We never silently PASS a typography check we could not actually perform.
 */
export function warningMatch(extracted: ExtractedField | null): FieldResult {
  const field: VerifiableField = 'governmentWarning';
  const expected = CANONICAL_WARNING;
  if (!extracted || extracted.rawText.trim() === '') {
    return { field, verdict: 'FAIL', expected, found: null, reason: 'government warning was not detected on the label' };
  }

  const found = extracted.rawText;
  if (normalize(found) !== normalize(expected)) {
    return { field, verdict: 'FAIL', expected, found, reason: 'warning wording does not match the statutory text (reworded, abbreviated, or altered)', evidence: extracted };
  }

  const styles = extracted.styles;
  if (!styles) {
    return { field, verdict: 'NEEDS_REVIEW', expected, found, reason: 'wording matches, but OCR could not determine typography (bold/case) — needs human review', evidence: extracted };
  }
  if (styles.isUppercase && styles.isBold) {
    return { field, verdict: 'PASS', expected, found, reason: 'wording matches and "GOVERNMENT WARNING:" is uppercase and bold', evidence: extracted };
  }
  const problems: string[] = [];
  if (!styles.isUppercase) problems.push('not all uppercase');
  if (!styles.isBold) problems.push('not bold');
  return { field, verdict: 'FAIL', expected, found, reason: `wording matches but typography is non-compliant: ${problems.join(', ')}`, evidence: extracted };
}
