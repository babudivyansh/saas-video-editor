// Amazon SNS message authentication, for the SES event webhook.
//
// SNS signs every message with a key whose certificate it links to. The link
// is part of the (untrusted) message, so it is only followed to an SNS host
// on amazonaws.com. A valid signature proves "some SNS topic sent this" —
// anyone can own a topic — so the caller must also match TopicArn to ours.
// https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html

import crypto from "node:crypto";

export interface SnsMessage {
  Type: string;
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  Signature: string;
  SignatureVersion: string;
  SigningCertURL: string;
  Subject?: string;
  Token?: string;
  SubscribeURL?: string;
}

const REQUIRED = [
  "Type", "MessageId", "TopicArn", "Message", "Timestamp", "Signature", "SignatureVersion", "SigningCertURL",
] as const;

/** null when it isn't an SNS message. */
export function parseSnsMessage(raw: unknown): SnsMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  return REQUIRED.every((k) => typeof m[k] === "string") ? (raw as SnsMessage) : null;
}

/** An https URL on Amazon's own SNS host. */
export function isSnsUrl(value: string | undefined): value is string {
  try {
    const u = new URL(value ?? "");
    return u.protocol === "https:" && !u.port && !u.username && /^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** The exact text SNS signs. Exported for tests. */
export function snsStringToSign(m: SnsMessage): string {
  const keys = m.Type === "Notification"
    ? (["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"] as const)
    : (["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"] as const);
  return keys.filter((k) => m[k] !== undefined).map((k) => `${k}\n${m[k]}\n`).join("");
}

const certs = new Map<string, string>();

/** Throws when the certificate can't be fetched, so the route can ask SNS to retry. */
export async function verifySnsSignature(m: SnsMessage): Promise<boolean> {
  if (!isSnsUrl(m.SigningCertURL) || !new URL(m.SigningCertURL).pathname.endsWith(".pem")) return false;
  const algorithm = m.SignatureVersion === "2" ? "RSA-SHA256" : m.SignatureVersion === "1" ? "RSA-SHA1" : null;
  if (!algorithm) return false;
  let pem = certs.get(m.SigningCertURL);
  if (!pem) {
    const r = await fetch(m.SigningCertURL, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!r.ok) throw new Error(`SNS certificate fetch failed: ${r.status}`);
    pem = await r.text();
    if (certs.size >= 10) certs.clear();
    certs.set(m.SigningCertURL, pem);
  }
  try {
    return crypto.createVerify(algorithm).update(snsStringToSign(m), "utf8").verify(pem, m.Signature, "base64");
  } catch {
    return false;
  }
}
