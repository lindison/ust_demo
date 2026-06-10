import { describe, it, expect } from 'vitest';
import { warningMatch } from '../src/matchers';
import { CANONICAL_WARNING } from '../src/warning-text';
import type { ExtractedField, TextStyles } from '@ust/shared-types';

const warn = (rawText: string, styles?: TextStyles, confidence = 0.99): ExtractedField => ({
  field: 'governmentWarning',
  rawText,
  confidence,
  styles,
});

const BOLD_CAPS: TextStyles = { isBold: true, isUppercase: true };

describe('warningMatch — the R5 matrix (exact wording + typography)', () => {
  it('PASS: exact wording, uppercase and bold', () => {
    expect(warningMatch(warn(CANONICAL_WARNING, BOLD_CAPS)).verdict).toBe('PASS');
  });

  it('FAIL: exact wording but title case (Jenny caught exactly this)', () => {
    expect(warningMatch(warn(CANONICAL_WARNING, { isBold: true, isUppercase: false })).verdict).toBe('FAIL');
  });

  it('FAIL: exact wording but not bold', () => {
    expect(warningMatch(warn(CANONICAL_WARNING, { isBold: false, isUppercase: true })).verdict).toBe('FAIL');
  });

  it('NEEDS_REVIEW: wording matches but typography undetermined — never a silent PASS', () => {
    expect(warningMatch(warn(CANONICAL_WARNING, undefined)).verdict).toBe('NEEDS_REVIEW');
  });

  it('FAIL: reworded / "creative" warning', () => {
    expect(warningMatch(warn('Warning: drinking may be harmful.', BOLD_CAPS)).verdict).toBe('FAIL');
  });

  it('FAIL: warning absent entirely', () => {
    expect(warningMatch(null).verdict).toBe('FAIL');
  });

  it('wording check is case-insensitive, but typography still enforced (caps required)', () => {
    // Lower-cased exact wording: wording matches, but isUppercase=false -> FAIL.
    expect(warningMatch(warn(CANONICAL_WARNING.toLowerCase(), { isBold: true, isUppercase: false })).verdict).toBe('FAIL');
  });
});
