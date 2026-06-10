import { describe, it, expect } from 'vitest';
import { fuzzyMatch, classifyScore } from '../src/matchers';
import { DEFAULT_THRESHOLDS } from '../src/thresholds';
import type { ExtractedField } from '@ust/shared-types';

const ex = (rawText: string, confidence = 0.99): ExtractedField => ({
  field: 'brandName',
  rawText,
  confidence,
});

describe('fuzzyMatch — the R6 three-tier matrix', () => {
  it('PASS: "STONE\'S THROW" vs "Stone’s Throw" (Dave\'s example — obvious equivalent)', () => {
    expect(fuzzyMatch('brandName', "STONE'S THROW", ex('Stone’s Throw')).verdict).toBe('PASS');
  });

  it('never auto-FAILs an obvious typo — it is PASS or NEEDS_REVIEW, never a hard reject (R6/P2)', () => {
    // Whether a single dropped letter lands in PASS or REVIEW is a tuning detail
    // (Gap G3); the product invariant is that it is NOT silently rejected.
    expect(fuzzyMatch('brandName', 'Old Tom Distillery', ex('Old Tom Distilery')).verdict).not.toBe('FAIL');
  });

  it('FAIL: a genuinely different brand', () => {
    expect(fuzzyMatch('brandName', 'Old Tom Distillery', ex("Pirate's Cove")).verdict).toBe('FAIL');
  });

  it('NEEDS_REVIEW: low OCR confidence downgrades even an exact match (R7)', () => {
    expect(fuzzyMatch('brandName', 'Old Tom Distillery', ex('Old Tom Distillery', 0.45)).verdict).toBe('NEEDS_REVIEW');
  });

  it('FAIL: field not located on the label', () => {
    const r = fuzzyMatch('brandName', 'Old Tom Distillery', null);
    expect(r.verdict).toBe('FAIL');
    expect(r.found).toBeNull();
  });

  it('FAIL: empty/whitespace-only OCR text is treated as not located (boundary)', () => {
    expect(fuzzyMatch('brandName', 'Old Tom Distillery', ex('   ')).verdict).toBe('FAIL');
  });

  it('every result carries a non-empty reason (SLO-7 invariant)', () => {
    expect(fuzzyMatch('brandName', 'A', ex('B')).reason.length).toBeGreaterThan(0);
  });
});

describe('classifyScore — boundary values (charter: test at the edge)', () => {
  const t = DEFAULT_THRESHOLDS;
  it('exactly the PASS threshold -> PASS', () => expect(classifyScore(0.95, t)).toBe('PASS'));
  it('just below PASS -> NEEDS_REVIEW', () => expect(classifyScore(0.9499, t)).toBe('NEEDS_REVIEW'));
  it('exactly the REVIEW threshold -> NEEDS_REVIEW', () => expect(classifyScore(0.8, t)).toBe('NEEDS_REVIEW'));
  it('just below REVIEW -> FAIL', () => expect(classifyScore(0.7999, t)).toBe('FAIL'));
  it('zero -> FAIL, one -> PASS (extremes)', () => {
    expect(classifyScore(0, t)).toBe('FAIL');
    expect(classifyScore(1, t)).toBe('PASS');
  });
});
