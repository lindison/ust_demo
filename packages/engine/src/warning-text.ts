/**
 * Canonical TTB government health warning statement (27 CFR § 16.21).
 *
 * ⚠️  TODO-verify (R5 source of truth) — the single most important string in the
 * system. R5 requires byte-exact wording and SLO-8 is 100%; an error here
 * invalidates the highest-stakes check. CONFIRM THIS VERBATIM against the actual
 * CFR before any verdict produced by warningMatch() is trusted. See design.md.
 */
export const CANONICAL_WARNING =
  'GOVERNMENT WARNING: (1) According to the Surgeon General, women should not ' +
  'drink alcoholic beverages during pregnancy because of the risk of birth defects. ' +
  '(2) Consumption of alcoholic beverages impairs your ability to drive a car or ' +
  'operate machinery, and may cause health problems.';
