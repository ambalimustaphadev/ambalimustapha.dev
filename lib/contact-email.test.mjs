// Regression tests for contact form email validation (lib/contact-email.ts).
// Run with `pnpm test` (Node's built-in test runner; Node strips the types).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMAIL_PATTERN, isValidEmail, MAX_EMAIL_LENGTH } from "./contact-email.ts";

// Generous ceiling: the old pattern took ~850 ms on the payload below, the new
// one well under a millisecond.
const FAST_MS = 50;

function timed(fn) {
  const start = performance.now();
  const result = fn();
  return { result, ms: performance.now() - start };
}

test("accepts normal addresses", () => {
  for (const email of [
    "visitor@example.com",
    "a@b.co",
    "first.last+tag@sub.example.co.uk",
    "o'brien@example.ie",
    "user_name-1@example-domain.com",
    "josé@example.es",
    "user@xn--bcher-kva.example",
  ]) {
    assert.equal(isValidEmail(email), true, email);
  }
});

test("rejects malformed addresses", () => {
  for (const email of [
    "plainaddress",
    "@example.com",
    "user@",
    "user@example",
    "user@@example.com",
    "user@exa@mple.com",
    "user name@example.com",
    "user@exa mple.com",
    "x@localhost",
  ]) {
    assert.equal(isValidEmail(email), false, email);
  }
});

test("rejects empty dots in the domain: a@b..c, a@.b.c, a@b.c.", () => {
  for (const email of ["a@b..c", "a@.b.c", "a@b.c."]) {
    assert.equal(isValidEmail(email), false, email);
  }
});

test("rejects an empty address", () => {
  assert.equal(isValidEmail(""), false);
});

test("enforces the maximum length", () => {
  const domain = "@example.com";
  const atLimit = "a".repeat(MAX_EMAIL_LENGTH - domain.length) + domain;
  assert.equal(atLimit.length, MAX_EMAIL_LENGTH);
  assert.equal(isValidEmail(atLimit), true);
  assert.equal(isValidEmail("a" + atLimit), false);
});

test("rejects control characters", () => {
  for (const ch of ["\u0000", "\u0001", "\u0008", "\u001b", "\u001f", "\u007f", "\u0085", "\u009f", "\t", "\n", "\r"]) {
    const label = "U+" + ch.charCodeAt(0).toString(16).padStart(4, "0");
    assert.equal(isValidEmail(`vis${ch}itor@example.com`), false, `local part ${label}`);
    assert.equal(isValidEmail(`visitor@exa${ch}mple.com`), false, `domain ${label}`);
  }
});

test("expects a trimmed value (callers trim first)", () => {
  assert.equal(isValidEmail(" visitor@example.com "), false);
});

// The payloads from the security audit, sized to fit the API's 32 KB body cap.
const REDOS_PAYLOADS = {
  "a@ + 'a.' x 15,900 + '@' (~31.8 KB)": "a@" + "a.".repeat(15_900) + "@",
  "a@b + '.' x 16,000 + ' x'": "a@b" + ".".repeat(16_000) + " x",
};

test("rejects the ReDoS payloads quickly", () => {
  for (const [label, payload] of Object.entries(REDOS_PAYLOADS)) {
    const { result, ms } = timed(() => isValidEmail(payload));
    assert.equal(result, false, label);
    assert.ok(ms < FAST_MS, `${label} took ${ms.toFixed(1)} ms`);
  }
});

test("the pattern itself is linear, even without the length check", () => {
  for (const [label, payload] of Object.entries(REDOS_PAYLOADS)) {
    const { result, ms } = timed(() => EMAIL_PATTERN.test(payload));
    assert.equal(result, false, label);
    assert.ok(ms < FAST_MS, `${label} took ${ms.toFixed(1)} ms`);
  }
});
