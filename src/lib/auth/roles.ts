export const APP_ROLES = ["customer", "house_helper", "nurse", "physiotherapist", "admin"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const PROVIDER_ROLES = ["house_helper", "nurse", "physiotherapist"] as const satisfies readonly AppRole[];
export const HEALTHCARE_ROLES = ["nurse", "physiotherapist"] as const satisfies readonly AppRole[];

export const isProviderRole = (role: AppRole) => (PROVIDER_ROLES as readonly AppRole[]).includes(role);

/** Where each role's dashboard lives. */
export const ROLE_HOME: Record<AppRole, string> = {
  customer: "/customer",
  house_helper: "/provider",
  nurse: "/provider",
  physiotherapist: "/provider",
  admin: "/admin",
};
