/**
 * Normalises Pakistani mobile numbers to E.164 (+923XXXXXXXXX).
 * Accepts: 03001234567, 0300-1234567, 0300 1234567, 923001234567, +92 300 1234567.
 * Returns null if the input is not a valid Pakistani mobile number.
 */
export function normalizePakistaniMobile(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "");
  let national: string | null = null;

  if (/^\+923\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^923\d{9}$/.test(digits)) national = digits.slice(2);
  else if (/^03\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^3\d{9}$/.test(digits)) national = digits;

  return national ? `+92${national}` : null;
}

/** +923001234567 → 0300 1234567 (for display). */
export function formatPakistaniMobile(e164: string): string {
  const m = /^\+92(3\d{2})(\d{7})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]}` : e164;
}
