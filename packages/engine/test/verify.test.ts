import { describe, it, expect } from 'vitest';
import { verifyLabel, overallVerdict, type ExtractedFields } from '../src/verify';
import { CANONICAL_WARNING } from '../src/warning-text';
import type { ApplicationData, FieldResult } from '@ust/shared-types';

const app: ApplicationData = {
  brandName: 'OLD TOM DISTILLERY',
  classType: 'Kentucky Straight Bourbon Whiskey',
  alcoholContent: { abvPercent: 45, proof: 90 },
  netContents: { value: 750, unit: 'mL' },
  producer: { name: 'Old Tom Distillery', address: '1 Main St, Bardstown, KY' },
  beverageType: 'spirits',
};

const good: ExtractedFields = {
  brandName: { field: 'brandName', rawText: 'Old Tom Distillery', confidence: 0.98 },
  classType: { field: 'classType', rawText: 'Kentucky Straight Bourbon Whiskey', confidence: 0.97 },
  alcoholContent: { field: 'alcoholContent', rawText: '45% Alc./Vol. (90 Proof)', confidence: 0.99 },
  netContents: { field: 'netContents', rawText: '750 mL', confidence: 0.99 },
  producer: { field: 'producer', rawText: 'Old Tom Distillery', confidence: 0.96 },
  governmentWarning: {
    field: 'governmentWarning',
    rawText: CANONICAL_WARNING,
    confidence: 0.95,
    styles: { isBold: true, isUppercase: true },
  },
};

describe('verifyLabel — end-to-end aggregation', () => {
  it('a fully compliant label -> overall PASS', () => {
    expect(verifyLabel(app, good).overallVerdict).toBe('PASS');
  });

  it('a non-compliant warning forces overall FAIL even when everything else passes', () => {
    const bad: ExtractedFields = {
      ...good,
      governmentWarning: { ...good.governmentWarning!, styles: { isBold: true, isUppercase: false } },
    };
    expect(verifyLabel(app, bad).overallVerdict).toBe('FAIL');
  });

  it('a low-confidence field yields overall NEEDS_REVIEW and surfaces a warning (R7)', () => {
    const lowConf: ExtractedFields = {
      ...good,
      brandName: { ...good.brandName!, confidence: 0.4 },
    };
    const out = verifyLabel(app, lowConf);
    expect(out.overallVerdict).toBe('NEEDS_REVIEW');
    expect(out.warnings.length).toBeGreaterThan(0);
  });

  it('every field result has a populated reason (SLO-7 invariant)', () => {
    for (const f of verifyLabel(app, good).fields) {
      expect(f.reason.length).toBeGreaterThan(0);
    }
  });
});

describe('overallVerdict — worst-of', () => {
  const mk = (verdict: FieldResult['verdict']): FieldResult => ({
    field: 'brandName',
    verdict,
    expected: 'x',
    found: 'x',
    reason: 'test',
  });

  it('any FAIL -> FAIL', () => expect(overallVerdict([mk('PASS'), mk('FAIL'), mk('NEEDS_REVIEW')])).toBe('FAIL'));
  it('any REVIEW (no FAIL) -> NEEDS_REVIEW', () => expect(overallVerdict([mk('PASS'), mk('NEEDS_REVIEW')])).toBe('NEEDS_REVIEW'));
  it('all PASS -> PASS', () => expect(overallVerdict([mk('PASS'), mk('PASS')])).toBe('PASS'));
});
