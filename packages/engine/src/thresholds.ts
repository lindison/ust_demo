/**
 * Engine tuning. These are config (env-overridable in the API), NOT hardcoded
 * magic numbers — they will be tuned against a real corpus (Gap G3). Defaults
 * are the spec-03 starting points and are deliberately conservative.
 */
export interface Thresholds {
  /** similarity >= this -> PASS */
  pass: number;
  /** similarity >= this (and < pass) -> NEEDS_REVIEW; below -> FAIL */
  review: number;
  /** OCR confidence below this routes the field to NEEDS_REVIEW (R7) */
  confFloor: number;
  /** allowed |label ABV - application ABV| */
  abvTolerance: number;
  /** allowed |proof - 2*ABV| before flagging internal inconsistency */
  proofTolerance: number;
  /** allowed net-contents difference after normalizing to mL */
  netContentsToleranceMl: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  pass: 0.95,
  review: 0.8,
  confFloor: 0.6,
  abvTolerance: 0,
  proofTolerance: 1,
  netContentsToleranceMl: 1,
};
