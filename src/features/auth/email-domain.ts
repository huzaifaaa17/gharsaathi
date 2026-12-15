import { promises as dns } from "node:dns";
import { DISPOSABLE_EMAIL_DOMAINS } from "./disposable-domains";

/**
 * Checks, before a confirmation code is sent, that an email address can
 * actually receive mail:
 *   1. common typos of big providers ("gmial.com") get a suggestion;
 *   2. throwaway / disposable inbox services are refused;
 *   3. the domain must exist and accept mail (DNS MX record, or an A/AAAA
 *      record as the standard fallback; a "null MX" means "no mail here").
 *
 * This cannot prove that the mailbox itself exists or belongs to the person:
 * big providers do not reveal that. The 8-digit code emailed at sign-up is
 * what proves it. DNS problems on our side (timeouts, server errors) never
 * block a sign-up: the check fails open and the code still decides.
 */

export type EmailCheck = { ok: true } | { ok: false; reason: "typo" | "disposable" | "noMail"; message: string };

export type MxResolver = {
  resolveMx: (domain: string) => Promise<{ exchange: string; priority: number }[]>;
  resolveAddress: (domain: string) => Promise<unknown[]>;
};

const TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmail.co": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahoo.co": "yahoo.com",
  "outlok.com": "outlook.com",
  "outlook.co": "outlook.com",
  "iclod.com": "icloud.com",
  "icloud.co": "icloud.com",
};

/** Reserved test domains (RFC 2606 / 6761). Allowed only against a local Supabase (dev, CI, e2e). */
const RESERVED = /(^|\.)(test|example|invalid|localhost)$|^example\.(com|net|org)$/;

const DNS_TIMEOUT_MS = 3000;

const defaultResolver: MxResolver = {
  resolveMx: (d) => dns.resolveMx(d),
  resolveAddress: async (d) => {
    const [v4, v6] = await Promise.allSettled([dns.resolve4(d), dns.resolve6(d)]);
    return [...(v4.status === "fulfilled" ? v4.value : []), ...(v6.status === "fulfilled" ? v6.value : [])];
  },
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), ms))]);
}

/** Domain answered "does not exist" / "no such record" (as opposed to a lookup failure). */
const isMissing = (e: unknown) => {
  const code = (e as { code?: string })?.code;
  return code === "ENOTFOUND" || code === "ENODATA" || code === "ENONAME";
};

export function isLocalSupabase(url: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost|host\.docker\.internal)(:\d+)?(\/|$)/.test(url ?? "");
}

export async function checkEmailDomain(
  email: string,
  opts: { resolver?: MxResolver; allowReserved?: boolean } = {},
): Promise<EmailCheck> {
  const domain = email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase().replace(/\.$/, "");
  const noMail: EmailCheck = { ok: false, reason: "noMail", message: "This email address cannot receive mail. Check the part after @." };
  if (!domain || !domain.includes(".")) return noMail;

  const suggestion = TYPOS[domain];
  if (suggestion) {
    return { ok: false, reason: "typo", message: `Did you mean ${email.slice(0, email.lastIndexOf("@"))}@${suggestion}?` };
  }
  if (isDisposable(domain)) {
    return { ok: false, reason: "disposable", message: "Temporary or disposable email addresses are not accepted. Use your personal email." };
  }
  if (RESERVED.test(domain)) return (opts.allowReserved ?? isLocalSupabase()) ? { ok: true } : noMail;

  const resolver = opts.resolver ?? defaultResolver;
  try {
    const mx = await withTimeout(resolver.resolveMx(domain), DNS_TIMEOUT_MS);
    // RFC 7505 "null MX": the domain explicitly accepts no mail.
    if (mx.length === 1 && (mx[0]!.exchange === "" || mx[0]!.exchange === ".")) return noMail;
    if (mx.length > 0) return { ok: true };
  } catch (e) {
    if (!isMissing(e)) return { ok: true }; // our DNS problem, not the user's
  }
  // No MX: mail falls back to the domain's own address record (RFC 5321).
  try {
    const addresses = await withTimeout(resolver.resolveAddress(domain), DNS_TIMEOUT_MS);
    return addresses.length > 0 ? { ok: true } : noMail;
  } catch (e) {
    return isMissing(e) ? noMail : { ok: true };
  }
}

/** The domain or any parent domain is a known disposable-inbox service. */
export function isDisposable(domain: string): boolean {
  const parts = domain.toLowerCase().split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (DISPOSABLE_EMAIL_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}
