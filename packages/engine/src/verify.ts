/**
 * Orchestration: take application data + extracted fields, run every matcher,
 * aggregate. Pure — no I/O, no clock, no OCR. Timings are added by the caller
 * (API), not here (spec 03 / A3).
 */
import type {
  ApplicationData,
  ExtractedField,
  FieldResult,
  Verdict,
  VerificationOutcome,
} from '@ust/shared-types';
import { abvMatch, fuzzyMatch, netContentsMatch, warningMatch } from './matchers';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';

/** OCR output keyed by field (the OCR adapter produces this; the engine consumes it). */
export interface ExtractedFields {
  brandName?: ExtractedField;
  classType?: ExtractedField;
  alcoholContent?: ExtractedField;
  netContents?: ExtractedField;
  producer?: ExtractedField;
  countryOfOrigin?: ExtractedField;
  governmentWarning?: ExtractedField;
}

/**
 * Worst-of aggregation (spec 03): any FAIL -> FAIL; else any NEEDS_REVIEW ->
 * NEEDS_REVIEW; else PASS. A warning FAIL is a FAIL, so it can never be masked.
 */
export function overallVerdict(fields: FieldResult[]): Verdict {
  if (fields.some((f) => f.verdict === 'FAIL')) return 'FAIL';
  if (fields.some((f) => f.verdict === 'NEEDS_REVIEW')) return 'NEEDS_REVIEW';
  return 'PASS';
}

export function verifyLabel(
  app: ApplicationData,
  extracted: ExtractedFields,
  t: Thresholds = DEFAULT_THRESHOLDS,
): VerificationOutcome {
  const fields: FieldResult[] = [
    fuzzyMatch('brandName', app.brandName, extracted.brandName ?? null, t),
    fuzzyMatch('classType', app.classType, extracted.classType ?? null, t),
    abvMatch(app.alcoholContent, extracted.alcoholContent ?? null, t),
    netContentsMatch(app.netContents, extracted.netContents ?? null, t),
    fuzzyMatch('producer', app.producer.name, extracted.producer ?? null, t),
  ];
  // Country of origin is conditional — required only for imports (R12).
  if (app.countryOfOrigin) {
    fields.push(fuzzyMatch('countryOfOrigin', app.countryOfOrigin, extracted.countryOfOrigin ?? null, t));
  }
  fields.push(warningMatch(extracted.governmentWarning ?? null));

  const warnings: string[] = [];
  const lowConf = fields.filter((f) => f.evidence !== undefined && f.evidence.confidence < t.confFloor).length;
  if (lowConf > 0) warnings.push(`low image confidence on ${lowConf} field(s) — see flagged items (R7)`);

  return { overallVerdict: overallVerdict(fields), fields, warnings };
}
