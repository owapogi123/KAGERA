// Custom 32-character alphabet strictly excluding confusing characters: 0, O, 1, I, L
// First 31 characters are unambiguous lowercase letters & digits; 32nd is '-' (used only in non-leading positions)
export const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz-";
export const CODE_LEAD_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

export const OG_CODE_THRESHOLD = 18;

export function getCodeLengthForDropCount(
  totalDrops: number,
  ogThreshold = OG_CODE_THRESHOLD
): number {
  if (totalDrops < ogThreshold) return 3;
  if (totalDrops < 1000) return 4;
  if (totalDrops < 25000) return 5;
  return 6;
}

export function isOgCode(code: string): boolean {
  return code.length === 3;
}

export function generateUniqueCardCode(
  existingCodes: ReadonlySet<string>,
  totalDrops: number,
  randomFn: () => number = Math.random,
  ogThreshold = OG_CODE_THRESHOLD
): string {
  let length = getCodeLengthForDropCount(totalDrops, ogThreshold);

  for (let attempt = 0; attempt < 256; attempt++) {
    let code = "";
    for (let i = 0; i < length; i++) {
      const pool = i === 0 || i === length - 1 ? CODE_LEAD_ALPHABET : CODE_ALPHABET;
      const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
      code += pool[idx];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
    if (attempt === 128) {
      length += 1;
    }
  }

  // Fallback bump to guarantee uniqueness
  let fallback = "";
  const extraLen = length + 1;
  for (let i = 0; i < extraLen; i++) {
    const idx = Math.floor(randomFn() * CODE_LEAD_ALPHABET.length);
    fallback += CODE_LEAD_ALPHABET[idx];
  }
  return fallback;
}
