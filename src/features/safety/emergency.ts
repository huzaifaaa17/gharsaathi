/**
 * Public emergency and help-line numbers in Pakistan. Listed for convenience
 * only: GharSaathi is not affiliated with these services and is not an
 * emergency service itself.
 */
export type EmergencyContact = { name: string; number: string; when: string; area: string };

export const EMERGENCY_CONTACTS: readonly EmergencyContact[] = [
  { name: "Police", number: "15", when: "Crime, threats, someone in danger", area: "All of Pakistan" },
  { name: "Rescue 1122", number: "1122", when: "Medical emergency, accident, rescue", area: "Where the service operates" },
  { name: "Edhi ambulance", number: "115", when: "Ambulance", area: "All of Pakistan" },
  { name: "Fire brigade", number: "16", when: "Fire", area: "All of Pakistan" },
  { name: "Motorway police", number: "130", when: "Help on motorways and national highways", area: "Motorways and highways" },
  { name: "Women's helpline", number: "1043", when: "Violence or harassment against women", area: "Punjab" },
  { name: "Child protection", number: "1121", when: "A child in danger or being abused", area: "Punjab" },
  { name: "Human rights helpline", number: "1099", when: "Legal advice on abuse and rights violations", area: "All of Pakistan" },
] as const;

/** tel: link for a number (digits only). */
export function telHref(number: string): string {
  return `tel:${number.replace(/[^0-9+]/g, "")}`;
}
