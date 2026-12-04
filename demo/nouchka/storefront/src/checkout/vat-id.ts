// Offline format check only: it does not tell whether the number is registered in VIES.
const FORMATS: Record<string, RegExp> = {
  FR: /^FR[0-9A-HJ-NP-Z]{2}\d{9}$/,
  DE: /^DE\d{9}$/,
  IT: /^IT\d{11}$/,
  ES: /^ES[0-9A-Z]\d{7}[0-9A-Z]$/,
  NL: /^NL\d{9}B\d{2}$/,
  BE: /^BE[01]\d{9}$/,
};

export interface ParsedVatId {
  /** Country prefix of the VAT ID, e.g. "DE". */
  country: string;
  /** Upper case, without spaces or separators. */
  normalized: string;
}

/** Returns null when the country is not supported or the format is wrong. */
export function parseVatId(raw: string): ParsedVatId | null {
  const normalized = raw.replace(/[\s.-]/g, '').toUpperCase();
  const country = normalized.slice(0, 2);
  const format = FORMATS[country];
  if (!format?.test(normalized)) return null;
  return { country, normalized };
}
