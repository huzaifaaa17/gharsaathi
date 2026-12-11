/** Normalises a CNIC to 12345-1234567-1. Returns null if it is not 13 digits. */
export function normalizeCnic(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(digits)) return null;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

/** 35202-1234567-1 → 35202-*******-1. Use everywhere a full CNIC is not strictly needed. */
export function maskCnic(cnic: string): string {
  const m = /^(\d{5})-\d{7}-(\d)$/.exec(cnic);
  return m ? `${m[1]}-*******-${m[2]}` : "*****-*******-*";
}
