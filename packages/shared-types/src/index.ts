/**
 * Shared domain types for the TTB label verification prototype.
 *
 * Pure TypeScript only — no runtime dependencies. Zod schemas for boundary
 * validation live in the API package (validation happens at the API edge, not
 * in the engine; the engine assumes well-typed input — see spec 01/03).
 */

/** Three-tier verdict — the core product decision (R6). Never a boolean. */
export type Verdict = 'PASS' | 'NEEDS_REVIEW' | 'FAIL';

export type VerifiableField =
  | 'brandName'
  | 'classType'
  | 'alcoholContent'
  | 'netContents'
  | 'producer'
  | 'countryOfOrigin'
  | 'governmentWarning';

/** Typography flags from OCR. Required for the R5(b) warning check. */
export interface TextStyles {
  isBold: boolean;
  isUppercase: boolean;
}

/** What OCR pulled off the artwork, with provenance for explainability/R7. */
export interface ExtractedField {
  field: VerifiableField;
  rawText: string;
  /** 0..1 from OCR; drives NEEDS_REVIEW on low confidence (R7). */
  confidence: number;
  /** For "show me where on the label" UX. */
  boundingPolygon?: number[];
  /** R5 typography. `undefined` = OCR could not determine style. */
  styles?: TextStyles;
}

export interface FieldResult {
  field: VerifiableField;
  verdict: Verdict;
  /** Expected value (from the application data, or the statutory constant for the warning). */
  expected: string;
  /** Found value from OCR; `null` = not located on the label. */
  found: string | null;
  /** Similarity 0..1 for fuzzy fields. */
  score?: number;
  /** Human-readable reason — WHY this verdict. Drives trust (R3/P2). Never empty. */
  reason: string;
  evidence?: ExtractedField;
}

export interface AlcoholContent {
  abvPercent: number;
  proof?: number;
}

export interface NetContents {
  value: number;
  unit: 'mL' | 'L' | 'fl oz';
}

export interface Producer {
  name: string;
  address: string;
}

/** Application data the agent is verifying against (R10: supplied, not fetched from COLA). */
export interface ApplicationData {
  brandName: string;
  classType: string;
  alcoholContent: AlcoholContent;
  netContents: NetContents;
  producer: Producer;
  /** Required only for imports (R12). */
  countryOfOrigin?: string;
  beverageType: 'beer' | 'wine' | 'spirits';
}

/** Engine output (timings are added by the caller, not the pure engine). */
export interface VerificationOutcome {
  overallVerdict: Verdict;
  fields: FieldResult[];
  /** Non-fatal issues, e.g. "low image confidence on N fields" (R7). */
  warnings: string[];
}
