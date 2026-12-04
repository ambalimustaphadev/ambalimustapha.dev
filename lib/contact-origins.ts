/**
 * Origins allowed to submit the contact form (app/api/contact/route.ts).
 * Browsers send the exact origin of the page making a POST ("scheme://host"
 * plus any non-default port), and it is compared against this set by exact
 * string match, so lookalikes such as "https://ambalimustapha.dev.evil.com"
 * never match. Every configured value is parsed and normalised first; anything
 * that isn't a bare origin is ignored with a warning rather than trusted.
 */

type OriginEnv = {
  NODE_ENV?: string;
  /** Set by Vercel: this deployment's hostname, e.g. "project-abc123.vercel.app". */
  VERCEL_URL?: string;
  /** Set by Vercel on Git deployments: the branch's stable hostname. */
  VERCEL_BRANCH_URL?: string;
  /** Optional, comma-separated extra origins, e.g. "http://localhost:3458". */
  CONTACT_ALLOWED_ORIGINS?: string;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** "https://host[:port]" for a bare origin, or null for anything else. */
function toOrigin(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  const bare =
    !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  return (secure || local) && bare ? url.origin : null;
}

export function buildAllowedOrigins(siteUrl: string, env: OriginEnv): Set<string> {
  const origins = new Set<string>();
  const add = (value: string, source: string) => {
    const origin = toOrigin(value.trim());
    if (origin) origins.add(origin);
    else console.warn(`Contact form: ignoring invalid allowed origin from ${source}.`);
  };

  add(siteUrl, "SITE_URL");

  // Vercel's own deployment hostnames, so preview deployments can submit.
  // Only accepted as plain *.vercel.app hostnames.
  for (const [name, host] of [
    ["VERCEL_URL", env.VERCEL_URL],
    ["VERCEL_BRANCH_URL", env.VERCEL_BRANCH_URL],
  ] as const) {
    if (!host) continue;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(host)) add(`https://${host}`, name);
    else console.warn(`Contact form: ignoring ${name}, which is not a *.vercel.app hostname.`);
  }

  if (env.NODE_ENV !== "production") {
    add("http://localhost:3000", "development default");
    add("http://127.0.0.1:3000", "development default");
  }

  for (const value of (env.CONTACT_ALLOWED_ORIGINS ?? "").split(",")) {
    if (value.trim()) add(value, "CONTACT_ALLOWED_ORIGINS");
  }
  return origins;
}
