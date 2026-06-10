import { describe, it, expect } from 'vitest';
import { normalize } from '../src/normalize';
import { similarity } from '../src/similarity';

describe('normalize', () => {
  it('makes "STONE\'S THROW" and curly-quote "Stone’s Throw" identical (R6 canonical case)', () => {
    expect(normalize("STONE'S THROW")).toBe(normalize('Stone’s Throw'));
  });

  it('collapses internal whitespace and trims', () => {
    expect(normalize('  Old   Tom  ')).toBe('old tom');
  });

  it('treats hyphen as a token separator, not a merge', () => {
    expect(normalize('Old-Tom')).toBe('old tom');
  });
});

describe('similarity (boundary anchors)', () => {
  it('is exactly 1.0 for normalized-equal brand variants', () => {
    expect(similarity(normalize("STONE'S THROW"), normalize('Stone’s Throw'))).toBe(1);
  });

  it('is low for unrelated strings', () => {
    expect(similarity(normalize('Old Tom Distillery'), normalize("Pirate's Cove"))).toBeLessThan(0.6);
  });
});
