const BN_TO_EN_DIGIT: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/**
 * Converts Bangla digits (০-৯) to ASCII digits (0-9).
 */
export function bnToEnDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (ch) => BN_TO_EN_DIGIT[ch] ?? ch);
}

/**
 * Allows typing both Bangla (০-৯) and English (0-9) digits plus a single decimal point ('.').
 * Never forces '0' or '0.005' when cleared — clearing returns ''.
 */
export function sanitizeFlexDecimalInput(raw: string): string {
  const cleaned = String(raw || '').replace(/,/g, '');
  let out = '';
  let hasDot = false;
  for (const ch of cleaned) {
    if ((ch >= '0' && ch <= '9') || (ch >= '০' && ch <= '৯')) {
      out += ch;
    } else if (ch === '.' && !hasDot) {
      hasDot = true;
      out += ch;
    }
  }
  return out;
}

/**
 * Parses numeric value from either English or Bangla digit strings.
 */
export function parseFlexNumber(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const ascii = bnToEnDigits(String(raw ?? '')).replace(/,/g, '').trim();
  if (!ascii || ascii === '.') return 0;
  const n = parseFloat(ascii);
  return Number.isFinite(n) ? n : 0;
}
