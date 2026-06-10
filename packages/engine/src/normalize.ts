/**
 * Normalize text for fuzzy comparison (spec 03). After this, "STONE'S THROW"
 * and "Stone's Throw" (curly quote) are byte-identical — the R6 canonical case.
 *
 * Steps: NFKC -> lowercase -> unify quotes -> hyphen/slash to space -> strip
 * identity-irrelevant punctuation -> collapse whitespace -> trim.
 */
export function normalize(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’‛`´]/g, "'") // curly / back apostrophes -> straight
    .replace(/[“”]/g, '"') // curly double quotes -> straight
    .replace(/[/\-]/g, ' ') // hyphen / slash separate tokens, not merge them
    .replace(/['".,!?;:()]/g, '') // punctuation that does not carry identity meaning
    .replace(/\s+/g, ' ')
    .trim();
}
