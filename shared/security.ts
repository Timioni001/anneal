/**
 * What the security check looks for. Fixed rules, no guessing.
 * Nothing here ever returns a secret or a person's data: only a masked start and end, or field names.
 */

interface SecretRule {
  name: string;
  source: string;
  /** Characters of the match that are safe to show, because every key of this kind starts with them. */
  prefix: RegExp;
}

const SECRET_RULES: readonly SecretRule[] = [
  { name: "Stripe secret key", source: "\\b[sr]k_live_[A-Za-z0-9]{20,}", prefix: /^[sr]k_live_/ },
  {
    name: "OpenAI key",
    source: "\\bsk-(?:proj-|svcacct-|admin-)?[\\w-]{20,}T3BlbkFJ[\\w-]{20,}",
    prefix: /^sk-(proj-|svcacct-|admin-)?/,
  },
  { name: "Anthropic key", source: "\\bsk-ant-(?:api|admin)\\d\\d-[\\w-]{60,}", prefix: /^sk-ant-(api|admin)\d\d-/ },
  { name: "GitHub token", source: "\\bgh[pousr]_[A-Za-z0-9]{36,}", prefix: /^gh[pousr]_/ },
  { name: "GitHub token", source: "\\bgithub_pat_[A-Za-z0-9]{22}_[A-Za-z0-9]{59}", prefix: /^github_pat_/ },
  { name: "Slack token", source: "\\bxox[abprs]-\\d[\\w-]{20,}", prefix: /^xox[abprs]-/ },
  { name: "SendGrid key", source: "\\bSG\\.[\\w-]{22}\\.[\\w-]{43}", prefix: /^SG\./ },
  { name: "Resend key", source: "\\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}", prefix: /^re_/ },
  { name: "Groq key", source: "\\bgsk_[A-Za-z0-9]{48,}", prefix: /^gsk_/ },
  { name: "Supabase secret key", source: "\\bsb_secret_[\\w-]{20,}", prefix: /^sb_secret_/ },
  {
    name: "private key",
    source: "-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\\\\n|\\s)*[A-Za-z0-9+/=]{40,}",
    prefix: /^-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  },
  {
    name: "database password",
    source:
      "\\b(?:postgres(?:ql)?|mysql|mongodb(?:\\+srv)?|rediss?)://[^\\s:/@\"'`<>${}]+:[^\\s:/@\"'`<>${}]{6,}@[\\w.-]+",
    prefix: /^[a-z+]+:\/\//,
  },
];

const JWT = "\\beyJ[\\w-]{10,}\\.eyJ[\\w-]{10,}\\.[\\w-]{20,}";
/** Text in documentation and samples, not a key. */
const PLACEHOLDER =
  /x{6,}|\*{4,}|example|your[-_]?|placeholder|changeme|user:pass|username:password|@(localhost|127\.|db(?![\w.])|host(?![\w.]))/i;

export interface LeakedSecret {
  name: string;
  masked: string;
  /** Finds this kind of secret again, for the test. */
  pattern: string;
  /** Only a service role token counts. The public one is meant to be in the page. */
  serviceRole?: true;
}

/** Repeated and counted-up characters are how people write fake keys. */
const looksReal = (secret: string): boolean =>
  !PLACEHOLDER.test(secret) && new Set(secret.replace(/^[a-z]+[-_]/, "")).size >= 10;

function isServiceRole(token: string): boolean {
  try {
    const body = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(body)) as { role?: unknown }).role === "service_role";
  } catch {
    return false;
  }
}

export function findSecrets(text: string): LeakedSecret[] {
  const found = new Map<string, LeakedSecret>();
  for (const { name, source, prefix } of SECRET_RULES) {
    for (const [match] of text.matchAll(new RegExp(source, "g"))) {
      if (!looksReal(match)) continue;
      const start = prefix.exec(match)?.[0] ?? "";
      // The end of a database address is its host, and a key block's end says nothing.
      const end = /:\/\/|BEGIN/.test(start) ? "" : match.slice(-4);
      found.set(match, { name, masked: `${start}…${end}`, pattern: source });
    }
  }
  for (const [match] of text.matchAll(new RegExp(JWT, "g"))) {
    if (isServiceRole(match))
      found.set(match, {
        name: "Supabase service role key",
        masked: `eyJ…${match.slice(-4)}`,
        pattern: JWT,
        serviceRole: true,
      });
  }
  return [...found.values()];
}

/** Files that hold settings and must never be served. */
export const PRIVATE_FILES = ["/.env", "/.env.local", "/.env.production", "/.git/config"] as const;
/** Bundlers put these in the page on purpose, so a file with only these gives nothing away. */
const PUBLIC_SETTING = /^(VITE|NEXT_PUBLIC|REACT_APP|PUBLIC|EXPO_PUBLIC|NUXT_PUBLIC|GATSBY)_|^(NODE_ENV|PORT|HOST)$/;

/** What an exposed file gives away, or null. A site that answers every address with its home page is fine. */
export function describePrivateFile(path: string, body: string): string | null {
  if (/^\s*<|<html|<!doctype/i.test(body)) return null;
  if (path === "/.git/config")
    return /^\[core\]/m.test(body) ? "the project's git folder, and with it the source code and its history" : null;
  const names = [...body.matchAll(/^(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*=\s*["']?[^\s"']/gm)].map((m) => m[1]!);
  const secret = names.filter((name) => !PUBLIC_SETTING.test(name));
  if (secret.length === 0) return null;
  const shown = secret.slice(0, 4).join(", ");
  return `the server's settings, including ${shown}${secret.length > 4 ? ` and ${secret.length - 4} more` : ""}`;
}

const CREDENTIAL_FIELD =
  /^(password|passwd|passwordhash|hashedpassword|encryptedpassword|passworddigest|resettoken|resetpasswordtoken|confirmationtoken|refreshtoken|totpsecret|mfasecret|apisecret|secretkey|ssn|socialsecuritynumber|cardnumber)$/;
const EMAIL_FIELD = /^(email|emailaddress|useremail|customeremail)$/;
const PERSONAL_FIELD =
  /^(phone|phonenumber|mobile|address|streetaddress|billingaddress|shippingaddress|homeaddress|dob|dateofbirth|birthdate|birthday|lastsigninat|lastloginat|ipaddress|lastip|stripecustomerid|salary)$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ExposedData {
  /** The fields that make it private, as the answer spells them. */
  fields: string[];
  records: number;
  credentials: boolean;
}

/**
 * Finds people's private data in an answer that a visitor who is not signed in received.
 * Emails alone do not count: contact pages and team lists publish those on purpose.
 */
export function findPrivateData(value: unknown): ExposedData | null {
  const plain = (key: string) => key.toLowerCase().replace(/[^a-z]/g, "");
  const filled = (v: unknown) =>
    typeof v === "string" ? v.trim() !== "" : typeof v === "number" || (!!v && typeof v === "object");
  const best = { credentials: new Map<string, number>(), personal: new Map<string, number>() };
  let budget = 50_000;
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object" || budget-- <= 0) return;
    if (Array.isArray(node)) return node.forEach(walk);
    const entries = Object.entries(node).filter(([, v]) => filled(v));
    const secret = entries.filter(
      ([k, v]) => typeof v === "string" && v.length >= 6 && CREDENTIAL_FIELD.test(plain(k)),
    );
    const email = entries.find(([k, v]) => EMAIL_FIELD.test(plain(k)) && typeof v === "string" && EMAIL.test(v));
    const personal = entries.filter(([k]) => PERSONAL_FIELD.test(plain(k)));
    const count = (into: Map<string, number>, keys: string[]) => {
      const id = JSON.stringify(keys);
      into.set(id, (into.get(id) ?? 0) + 1);
    };
    // Form labels and translations also have a "password" field. A record of a person has an id or an email as well.
    if (secret.length > 0 && (email || entries.some(([k]) => /^_?id$|^uuid$/i.test(k))))
      count(best.credentials, [...(email ? [email[0]] : []), ...secret.map(([k]) => k)]);
    else if (email && personal.length > 0) count(best.personal, [email[0], ...personal.map(([k]) => k)]);
    for (const [, v] of entries) walk(v);
  };
  walk(value);
  const top = (from: Map<string, number>) => [...from].sort((a, b) => b[1] - a[1])[0];
  const credentials = top(best.credentials);
  const chosen = credentials ?? top(best.personal);
  // One record can be the site's own contact details.
  if (!chosen || (!credentials && chosen[1] < 3)) return null;
  return { fields: JSON.parse(chosen[0]) as string[], records: chosen[1], credentials: credentials !== undefined };
}

const SESSION_COOKIE =
  /^(__Secure-|__Host-)?(connect\.sid|phpsessid|jsessionid|asp\.net_sessionid|laravel_session|(next-auth|authjs)\.session-token|session|sessionid|session_id|session_token|sid|auth|auth_token|access_token|refresh_token|jwt|_\w+_session)$/i;

/** The name of a sign-in cookie that any script on the page could read, from one Set-Cookie header. */
export function readableSessionCookie(header: string): string | null {
  const [pair = "", ...attributes] = header.split(";");
  const [name = "", value = ""] = [pair.slice(0, pair.indexOf("=")).trim(), pair.slice(pair.indexOf("=") + 1).trim()];
  if (!SESSION_COOKIE.test(name) || value.length < 16) return null;
  return attributes.some((attribute) => attribute.trim().toLowerCase() === "httponly") ? null : name;
}

/** An address that says it is for staff. */
export const isAdminPath = (path: string): boolean =>
  /^\/(admin|administrator|backoffice|back-office)(\/|$)/i.test(path);
/** Words of a page that turned the visitor away. */
export const TURNED_AWAY =
  /\b(sign|log)[ -]?(in|on)\b|password|unauthori[sz]ed|forbidden|access denied|not allowed|permission|not found|\b404\b|does ?n.t exist/i;
