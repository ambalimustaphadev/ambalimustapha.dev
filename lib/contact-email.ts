/**
 * Email address validation for the contact form, shared by the API route
 * (app/api/contact/route.ts) and the client-side form so both agree.
 *
 * Deliberately simple: one "@", a non-empty local part, and a domain of at
 * least two dot-separated labels. It isn't a full RFC 5322 parser; the goal is
 * to reject obvious mistakes and anything that could misbehave as a Reply-To
 * address, cheaply and predictably.
 */

/** RFC 5321 maximum mailbox length. */
export const MAX_EMAIL_LENGTH = 254;

/**
 * Domain labels can't contain dots, so each "." in the domain can only be
 * matched one way and the pattern runs in linear time. The previous pattern
 * (/^[^\s@]+@[^\s@]+\.[^\s@]+$/) let the domain split at any dot, which made
 * crafted input backtrack quadratically (~0.85 s for a 32 KB address).
 */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** C0 controls, DEL and C1 controls: never valid in an address or header. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * Whether `email` (already trimmed) is acceptable. The length is checked first,
 * so no regex ever runs on more than MAX_EMAIL_LENGTH characters.
 */
export function isValidEmail(email: string): boolean {
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return false;
  if (CONTROL_CHARACTERS.test(email)) return false;
  return EMAIL_PATTERN.test(email);
}
