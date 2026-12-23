// Amazon SES — API v2 SendEmail through the AWS SDK (it signs the request).
//
// Our EmailMessage id goes in the `msg` tag, which SES echoes in every event
// it publishes (mail.tags.msg), so a webhook finds the message even when the
// send itself timed out and we never saw a MessageId.
//
// The SDK's own retries are OFF (maxAttempts: 1): it would re-send after a
// timeout, which can deliver a second copy. The router decides what to retry.
//
// SES counts as configured only once SES_REGION is set. The AWS keys alone
// don't mean it: every deployment has those for S3.

import {
  GetAccountCommand, GetEmailIdentityCommand, SendEmailCommand, SESv2Client,
} from "@aws-sdk/client-sesv2";
import { env } from "@/lib/env";
import { PRODUCT_NAME } from "@/lib/email/tokens";
import { classifyNetworkError, isAmbiguousStatus, networkOutcome, sanitizeError, SEND_TIMEOUT_MS } from "../http";
import type { EmailProvider, ErrorClass, HealthCheckResult, OutboundEmail, SendOutcome } from "../types";

function senderEmail(): string | undefined {
  return env.SES_SENDER_EMAIL || env.EMAIL_FROM || undefined;
}

/** A dedicated SES key pair when both halves are set, else the app's AWS keys. */
function credentials(): { accessKeyId: string; secretAccessKey: string } {
  if (env.SES_ACCESS_KEY_ID && env.SES_SECRET_ACCESS_KEY) {
    return { accessKeyId: env.SES_ACCESS_KEY_ID, secretAccessKey: env.SES_SECRET_ACCESS_KEY };
  }
  return { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY };
}

let client: SESv2Client | null = null;
function ses(): SESv2Client {
  client ??= new SESv2Client({ region: env.SES_REGION, credentials: credentials(), maxAttempts: 1 });
  return client;
}

interface AwsError { name?: string; message?: string; $metadata?: { httpStatusCode?: number } }

const AUTH_ERRORS = new Set([
  "AccessDeniedException", "AccessDenied", "UnrecognizedClientException", "InvalidClientTokenId",
  "InvalidSignatureException", "SignatureDoesNotMatch", "ExpiredTokenException", "MissingAuthenticationTokenException",
]);

/** Exported for tests. `status` undefined = no HTTP response came back. */
export function classifySes(err: unknown): { errorClass: ErrorClass; code: string; quotaPeriod?: "day" } {
  const e = (err && typeof err === "object" ? err : {}) as AwsError;
  const status = e.$metadata?.httpStatusCode;
  if (!status) return classifyNetworkError(err);
  const code = e.name ?? `http_${status}`;
  const msg = (e.message ?? "").toLowerCase();

  if (code === "AccountSuspendedException" || code === "SendingPausedException") return { errorClass: "suspended", code };
  if (/daily (message|sending) quota/.test(msg)) return { errorClass: "quota", code, quotaPeriod: "day" };
  if (AUTH_ERRORS.has(code)) return { errorClass: "auth", code };
  // "Email address is not verified": our sender, or — while the account is
  // still in the SES sandbox — any recipient. Ours to fix either way; the
  // address is fine, so another provider must still get its turn.
  if (code === "MailFromDomainNotVerifiedException" || /not verified/.test(msg)) return { errorClass: "sender_config", code };
  // The configuration set named in SES_CONFIGURATION_SET doesn't exist.
  if (code === "NotFoundException") return { errorClass: "sender_config", code };
  if (status === 429 || /throttl|toomanyrequests|limitexceeded/i.test(code)) return { errorClass: "rate_limit", code };
  if (/missing final '@domain'|illegal address|invalid (email|address)|local address contains|domain contains/.test(msg)) {
    return { errorClass: "recipient", code };
  }
  if (isAmbiguousStatus(status)) return { errorClass: "unknown_outcome", code };
  if (status >= 500) return { errorClass: "transient", code };
  if (status === 401 || status === 403) return { errorClass: "auth", code };
  return { errorClass: "invalid_request", code };
}

export const sesProvider: EmailProvider = {
  name: "ses",

  isConfigured() {
    const c = credentials();
    return Boolean(env.SES_REGION && c.accessKeyId && c.secretAccessKey && senderEmail());
  },

  async send(email: OutboundEmail, signal?: AbortSignal): Promise<SendOutcome> {
    const started = Date.now();
    const timeout = AbortSignal.timeout(SEND_TIMEOUT_MS);
    const utf8 = (Data: string) => ({ Data, Charset: "UTF-8" });
    // SES refuses headers it sets itself: pass only the unsubscribe pair and X- ones.
    const headers = Object.entries(email.headers)
      .filter(([k]) => /^(list-unsubscribe|list-unsubscribe-post|x-.+)$/i.test(k))
      .map(([Name, Value]) => ({ Name, Value }));
    try {
      const r = await ses().send(
        new SendEmailCommand({
          FromEmailAddress: `${env.SES_SENDER_NAME || PRODUCT_NAME} <${senderEmail()}>`,
          Destination: { ToAddresses: [email.to] },
          ...(email.replyTo ? { ReplyToAddresses: [email.replyTo] } : {}),
          Content: {
            Simple: {
              Subject: utf8(email.subject),
              Body: { Html: utf8(email.html), Text: utf8(email.text) },
              ...(headers.length ? { Headers: headers } : {}),
              ...(email.attachments?.length
                ? {
                    Attachments: email.attachments.map((a) => ({
                      FileName: a.filename, RawContent: a.content, ContentType: a.contentType,
                    })),
                  }
                : {}),
            },
          },
          EmailTags: [
            { Name: "msg", Value: email.messageId },
            { Name: "template", Value: email.templateId.replace(/[^A-Za-z0-9_-]/g, "_") },
          ],
          ...(env.SES_CONFIGURATION_SET ? { ConfigurationSetName: env.SES_CONFIGURATION_SET } : {}),
        }),
        { abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout },
      );
      return { ok: true, providerMessageId: r.MessageId ?? null, latencyMs: Date.now() - started };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const c = classifySes(err);
      if (!(err as AwsError)?.$metadata?.httpStatusCode) {
        return networkOutcome({ kind: "network", errorClass: c.errorClass as "transient" | "unknown_outcome", code: c.code, latencyMs });
      }
      return { ok: false, ...c, message: sanitizeError((err as AwsError).message ?? c.code), latencyMs };
    }
  },

  async healthCheck(): Promise<HealthCheckResult> {
    if (!this.isConfigured()) {
      return { ok: false, errorClass: "auth", code: "not_configured", message: "SES_REGION, AWS keys or sender not set" };
    }
    const opts = () => ({ abortSignal: AbortSignal.timeout(8000) });
    try {
      const acct = await ses().send(new GetAccountCommand({}), opts());
      const max = acct.SendQuota?.Max24HourSend;
      // -1 = no quota.
      const reportedRemaining = max == null || max < 0
        ? null
        : Math.max(0, Math.floor(max - (acct.SendQuota?.SentLast24Hours ?? 0)));
      if (acct.SendingEnabled === false) {
        return { ok: false, errorClass: "suspended", code: "sending_disabled", message: "AWS has paused sending for this account", reportedRemaining };
      }
      // In the sandbox SES only mails verified addresses, so real users would be refused.
      if (!acct.ProductionAccessEnabled) {
        return {
          ok: false, errorClass: "sender_config", code: "sandbox", reportedRemaining,
          message: "SES is still in the sandbox: request production access in the AWS console",
        };
      }
      return { ok: true, reportedRemaining, senderVerified: await senderVerified() };
    } catch (err) {
      const c = classifySes(err);
      return { ok: false, errorClass: c.errorClass, code: c.code, message: sanitizeError((err as AwsError)?.message ?? c.code) };
    }

    /** The exact address or its domain is a verified identity; null = couldn't tell. */
    async function senderVerified(): Promise<boolean | null> {
      const from = senderEmail() ?? "";
      let missing = 0;
      for (const EmailIdentity of [from.split("@")[1], from]) {
        try {
          const id = await ses().send(new GetEmailIdentityCommand({ EmailIdentity }), opts());
          if (id.VerifiedForSendingStatus) return true;
          missing += 1;
        } catch (err) {
          if ((err as AwsError)?.name === "NotFoundException") missing += 1;
        }
      }
      return missing === 2 ? false : null;
    }
  },
};
