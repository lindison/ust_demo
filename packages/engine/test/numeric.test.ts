import { describe, it, expect } from 'vitest';
import { abvMatch, parseAbv, netContentsMatch, parseNetContents } from '../src/matchers';
import type { ExtractedField } from '@ust/shared-types';

const ex = (rawText: string, confidence = 0.99): ExtractedField => ({
  field: 'alcoholContent',
  rawText,
  confidence,
});

describe('parseAbv', () => {
  it('parses ABV and proof from a real label string', () => {
    expect(parseAbv('45% Alc./Vol. (90 Proof)')).toEqual({ abv: 45, proof: 90 });
  });
  it('boundary: parses 0%', () => {
    expect(parseAbv('0% ABV').abv).toBe(0);
  });
});

describe('abvMatch', () => {
  it('PASS when ABV matches and proof is consistent (proof = 2×ABV)', () => {
    expect(abvMatch({ abvPercent: 45, proof: 90 }, ex('45% Alc./Vol. (90 Proof)')).verdict).toBe('PASS');
  });
  it('FAIL when ABV differs beyond tolerance', () => {
    expect(abvMatch({ abvPercent: 40 }, ex('45% Alc./Vol.')).verdict).toBe('FAIL');
  });
  it('NEEDS_REVIEW when proof is inconsistent with ABV', () => {
    expect(abvMatch({ abvPercent: 45 }, ex('45% Alc./Vol. (80 Proof)')).verdict).toBe('NEEDS_REVIEW');
  });
  it('NEEDS_REVIEW when ABV cannot be parsed (no crash)', () => {
    expect(abvMatch({ abvPercent: 45 }, ex('forty-five percent')).verdict).toBe('NEEDS_REVIEW');
  });
});

describe('netContentsMatch (unit-normalized)', () => {
  it('PASS: 750 mL equals 0.75 L', () => {
    expect(netContentsMatch({ value: 0.75, unit: 'L' }, ex('750 mL')).verdict).toBe('PASS');
  });
  it('FAIL: wrong volume', () => {
    expect(netContentsMatch({ value: 750, unit: 'mL' }, ex('500 mL')).verdict).toBe('FAIL');
  });
  it('NEEDS_REVIEW: unparseable net contents', () => {
    expect(netContentsMatch({ value: 750, unit: 'mL' }, ex('a bottle')).verdict).toBe('NEEDS_REVIEW');
  });
  it('parseNetContents normalizes units to mL', () => {
    expect(parseNetContents('0.75 L')).toEqual({ ml: 750 });
  });
});
