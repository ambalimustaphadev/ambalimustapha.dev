import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Resend } from "resend";
import { CONTACT_EMAIL, SITE_NAME, SITE_URL } from "@/lib/constants";
import { isValidEmail, MAX_EMAIL_LENGTH } from "@/lib/contact-email";
import { buildAllowedOrigins } from "@/lib/contact-origins";
import {
  buildContactNotificationHtml,
  buildContactNotificationText,
} from "@/lib/email/contact-notification";

const NOTIFICATION_SUBJECT = "New portfolio enquiry";

const MAX_NAME_LENGTH = 100;
const MIN_MESSAGE_LENGTH = 10;
const MAX_MESSAGE_LENGTH = 5000;

// Largest request body accepted. The longest valid submission (5,000
// characters of message plus name and email) fits well within this.
const MAX_BODY_BYTES = 32 * 1024;

// Computed once per server instance (environment variables don't change at
// runtime). See lib/contact-origins.ts for what is allowed and why.
let allowedOrigins: Set<string> | undefined;
function getAllowedOrigins(): Set<string> {
  allowedOrigins ??= buildAllowedOrigins(SITE_URL, process.env);
  return allowedOrigins;
}

// Best-effort, per-instance rate limit: a few requests per IP per window. It
// resets on cold start and isn't shared across serverless instances, so it
// only slows down casual abuse from a single client. Durable limiting belongs
// in front of the function (a Vercel Firewall rate-limit rule on this path).
const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const submissionsByIp = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (submissionsByIp.get(ip) ?? []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS,
  );

  if (recent.length >= RATE_LIMIT_MAX) {
    submissionsByIp.set(ip, recent);
    return true;
  }

  recent.push(now);
  submissionsByIp.set(ip, recent);

  // Opportunistic cleanup so this map doesn't grow unbounded on a long-lived instance.
  if (submissionsByIp.size > 500) {
    for (const [key, timestamps] of submissionsByIp) {
      if (timestamps.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) {
        submissionsByIp.delete(key);
      }
    }
  }

  return false;
}

function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

/** Strips control/newline characters so user input can't inject extra email headers or lines. */
function sanitizeForHeader(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\r\n\t\x00-\x1f]+/g, " ").trim();
}

type ContactPayload = {
  name?: unknown;
  email?: unknown;
  message?: unknown;
  company?: unknown; // honeypot field — real visitors never fill this in
};

export async function POST(request: Request) {
  // Only the site's own pages may submit, and only as JSON. Requiring JSON
  // also means a cross-site page can't submit without a CORS preflight, which
  // this route never approves.
  const origin = request.headers.get("origin");
  if (!origin || !getAllowedOrigins().has(origin)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json(
      { error: "Requests must be sent as JSON." },
      { status: 415 },
    );
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request too large." }, { status: 413 });
  }

  const ip = getClientIp(request);
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many messages sent recently. Please try again later." },
      { status: 429 },
    );
  }

  let body: ContactPayload;
  try {
    // Read as text first so a body without a Content-Length is capped too.
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Request too large." }, { status: 413 });
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    body = parsed as ContactPayload;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { name, email, message, company } = body;

  // Honeypot: bots fill every field, real users never see this one.
  if (typeof company === "string" && company.trim().length > 0) {
    return NextResponse.json({ success: true });
  }

  if (typeof name !== "string" || name.trim().length < 2) {
    return NextResponse.json(
      { error: "Please enter your name." },
      { status: 400 },
    );
  }
  if (name.trim().length > MAX_NAME_LENGTH) {
    return NextResponse.json(
      { error: "Your name is too long." },
      { status: 400 },
    );
  }

  // Length first, so no pattern ever runs on an oversized value.
  if (typeof email === "string" && email.trim().length > MAX_EMAIL_LENGTH) {
    return NextResponse.json(
      { error: "That email address is too long." },
      { status: 400 },
    );
  }
  if (typeof email !== "string" || !isValidEmail(email.trim())) {
    return NextResponse.json(
      { error: "Please enter a valid email address." },
      { status: 400 },
    );
  }

  if (typeof message !== "string" || message.trim().length < MIN_MESSAGE_LENGTH) {
    return NextResponse.json(
      { error: "Please write a short message (at least 10 characters)." },
      { status: 400 },
    );
  }
  if (message.trim().length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      { error: "Your message is too long." },
      { status: 400 },
    );
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("Contact form: RESEND_API_KEY is not configured.");
    return NextResponse.json(
      {
        error:
          "The contact form isn't fully set up yet. Please email me directly instead.",
      },
      { status: 503 },
    );
  }

  // Defense in depth: email is already validated against a regex with no
  // whitespace allowed, but the name is free text, so strip anything that
  // could otherwise inject extra lines into the email body.
  const trimmedName = sanitizeForHeader(name);
  const trimmedEmail = email.trim();
  const trimmedMessage = message.trim();

  // Sender must be a verified Resend domain/address. Falls back to Resend's
  // shared sandbox address until a custom domain is verified.
  const fromAddress = process.env.CONTACT_FROM_EMAIL || "onboarding@resend.dev";
  // Recipient defaults to the site's public contact address (contact@ambalimustapha.dev),
  // overridable via env if ever needed.
  const toAddress = process.env.CONTACT_TO_EMAIL || CONTACT_EMAIL;

  const resend = new Resend(apiKey);
  const notification = {
    name: trimmedName,
    email: trimmedEmail,
    message: trimmedMessage,
  };

  try {
    const { error } = await resend.emails.send({
      from: `${SITE_NAME} <${fromAddress}>`,
      to: toAddress,
      replyTo: trimmedEmail,
      subject: NOTIFICATION_SUBJECT,
      // The subject is identical for every enquiry, so Gmail would otherwise
      // stack them into one conversation. A unique X-Entity-Ref-ID keeps each
      // enquiry as its own thread (https://resend.com/docs/dashboard/emails/custom-headers).
      headers: { "X-Entity-Ref-ID": randomUUID() },
      // All user input is HTML-escaped inside the template builder.
      html: buildContactNotificationHtml(notification),
      text: buildContactNotificationText(notification),
    });

    if (error) {
      console.error("Contact form: Resend error", error);
      return NextResponse.json(
        {
          error:
            "Something went wrong while sending your message. Please try again or email me directly.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Contact form: unexpected error", err);
    return NextResponse.json(
      {
        error:
          "Something went wrong while sending your message. Please try again or email me directly.",
      },
      { status: 500 },
    );
  }
}
