import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Content Security Policy. Everything the site loads is its own: scripts,
 * styles, the self-hosted fonts (next/font), images, the screen recording and
 * the contact API. 'unsafe-inline' scripts are still required because the
 * pages are statically generated, so Next.js' inline bootstrap scripts and the
 * JSON-LD blocks can't carry a per-request nonce (that would need middleware
 * and dynamic rendering of every page). Development additionally needs eval
 * (React's debugging) and a websocket for hot reloading.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  // Inline <script> blocks are needed (above), but inline event-handler
  // attributes (onclick="…", onerror="…") never are: React attaches handlers
  // itself. Blocking them stops the most common injected-markup payloads.
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // Same value Vercel already sends. No includeSubDomains/preload: those would
  // commit every subdomain (e.g. the mail-sending ones) to HTTPS-only.
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Legacy equivalent of frame-ancestors 'none' for older browsers.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nothing on the site uses these; fullscreen stays available to the video.
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), fullscreen=(self)",
  },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework in an X-Powered-By response header.
  poweredByHeader: false,
  // The Reeni template's SCSS (styles/scss) predates some Dart Sass
  // deprecations. Same settings the template ships with, minus "mixed-decls",
  // which current Dart Sass reports as obsolete.
  sassOptions: {
    quietDeps: true,
    silenceDeprecations: ["legacy-js-api"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
