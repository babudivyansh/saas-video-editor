import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { NextRequest } from "next/server";

// ── A tiny in-memory prisma: just the calls webhooks.ts makes ──────────────
type Msg = { id: string; status: string; providerMessageId: string | null; acceptedAt: Date | null; provider: string | null; deliveredAt?: Date; failedAt?: Date; openedAt?: Date | null; clickedAt?: Date | null };
type Ev = { id: string; provider: string; eventKey: string; processedAt: Date | null; matched?: boolean };
const messages = new Map<string, Msg>();
const events: Ev[] = [];
let failNextMessageUpdate = false;

vi.mock("@/lib/prisma", () => ({
  prisma: {
    emailWebhookEvent: {
      findUnique: vi.fn(async ({ where }: { where: { provider_eventKey: { provider: string; eventKey: string } } }) =>
        events.find((e) => e.provider === where.provider_eventKey.provider && e.eventKey === where.provider_eventKey.eventKey) ?? null),
      create: vi.fn(async ({ data }: { data: Omit<Ev, "id" | "processedAt"> }) => {
        const row = { ...data, id: `ev${events.length + 1}`, processedAt: null };
        events.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Ev> }) => Object.assign(events.find((e) => e.id === where.id)!, data)),
    },
    emailMessage: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => messages.get(where.id) ?? null),
      findFirst: vi.fn(async ({ where }: { where: { providerMessageId: string } }) =>
        [...messages.values()].find((m) => m.providerMessageId === where.providerMessageId) ?? null),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string } & Record<string, unknown>; data: Partial<Msg> }) => {
        if (failNextMessageUpdate) { failNextMessageUpdate = false; throw new Error("db down"); }
        const m = messages.get(where.id);
        if (!m) return { count: 0 };
        // Every other where-field must match (null matches unset).
        for (const [k, v] of Object.entries(where)) {
          if (k === "id") continue;
          const cur = (m as Record<string, unknown>)[k];
          if (v === null ? cur != null : cur !== v) return { count: 0 };
        }
        Object.assign(m, data);
        return { count: 1 };
      }),
    },
  },
}));
const suppressed: string[] = [];
vi.mock("@/lib/email/suppression", () => ({
  markDelivery: vi.fn(async () => undefined),
  suppress: vi.fn(async (email: string) => { suppressed.push(email); }),
}));
vi.mock("@/lib/env", () => ({ env: { BREVO_WEBHOOK_SECRET: "brevo-secret", SES_SNS_TOPIC_ARN: "arn:aws:sns:ap-south-1:1:ses-events" } }));

const W = await import("./webhooks");
const brevoRoute = await import("@/app/api/webhooks/brevo/route");
const sesRoute = await import("@/app/api/webhooks/ses/route");
const { snsStringToSign } = await import("./sns");

const MSG_ID = "11111111-2222-3333-4444-555555555555";

beforeEach(() => {
  messages.clear();
  events.length = 0;
  suppressed.length = 0;
  failNextMessageUpdate = false;
  messages.set(MSG_ID, { id: MSG_ID, status: "accepted", providerMessageId: "<brevo-1@relay>", acceptedAt: new Date(), provider: "brevo" });
});

function brevoReq(body: unknown, auth: string | null = "Bearer brevo-secret") {
  return new NextRequest("https://clipiro.com/api/webhooks/brevo", {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const brevoEvent = (event: string, ts: number, extra: Record<string, unknown> = {}) =>
  ({ event, email: "person@example.com", "message-id": "<brevo-1@relay>", ts_epoch: ts, tags: ["otp", `msg:${MSG_ID}`], ...extra });

describe("verifySharedSecret", () => {
  it("accepts bearer and basic-auth forms of the secret, and nothing else", () => {
    expect(W.verifySharedSecret("Bearer s3cret", "s3cret")).toBe(true);
    expect(W.verifySharedSecret(`Basic ${Buffer.from("user:s3cret").toString("base64")}`, "s3cret")).toBe(true);
    expect(W.verifySharedSecret("Bearer wrong", "s3cret")).toBe(false);
    expect(W.verifySharedSecret(`Basic ${Buffer.from("s3cret").toString("base64")}`, "s3cret")).toBe(false);
    expect(W.verifySharedSecret(null, "s3cret")).toBe(false);
    expect(W.verifySharedSecret("Bearer anything", undefined)).toBe(false); // fails closed
  });
});

describe("Brevo webhook route", () => {
  it("a valid delivered event marks the message delivered", async () => {
    const res = await brevoRoute.POST(brevoReq(brevoEvent("delivered", 1000)));
    expect(res.status).toBe(200);
    expect(messages.get(MSG_ID)!.status).toBe("delivered");
  });

  it("rejects a bad token with 401 and changes nothing", async () => {
    const res = await brevoRoute.POST(brevoReq(brevoEvent("hard_bounce", 1000), "Bearer nope"));
    expect(res.status).toBe(401);
    expect(messages.get(MSG_ID)!.status).toBe("accepted");
    expect(suppressed).toHaveLength(0);
  });

  it("a duplicate delivery is acknowledged and not applied twice", async () => {
    await brevoRoute.POST(brevoReq(brevoEvent("delivered", 1000)));
    const res = await brevoRoute.POST(brevoReq(brevoEvent("delivered", 1000)));
    expect(await res.json()).toMatchObject({ duplicate: 1, applied: 0 });
  });

  it("out-of-order: a late 'request' or 'deferred' never regresses a delivered message", async () => {
    await brevoRoute.POST(brevoReq(brevoEvent("delivered", 2000)));
    const res = await brevoRoute.POST(brevoReq(brevoEvent("deferred", 1500)));
    expect(await res.json()).toMatchObject({ stale: 1 });
    expect(messages.get(MSG_ID)!.status).toBe("delivered");
  });

  it("a hard bounce marks bounced and suppresses the address", async () => {
    await brevoRoute.POST(brevoReq(brevoEvent("hard_bounce", 1000)));
    expect(messages.get(MSG_ID)!.status).toBe("bounced");
    expect(suppressed).toEqual(["person@example.com"]);
  });

  it("an unknown message id is recorded and acknowledged", async () => {
    const res = await brevoRoute.POST(brevoReq({ event: "delivered", "message-id": "<other@relay>", ts_epoch: 5, email: "x@y.z" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ unmatched: 1 });
  });

  it("malformed payloads are a 400", async () => {
    expect((await brevoRoute.POST(brevoReq("{not json"))).status).toBe(400);
    expect((await brevoRoute.POST(brevoReq({ nothing: true }))).status).toBe(400);
  });

  it("a processing failure returns 500, and the provider's retry is then applied", async () => {
    failNextMessageUpdate = true;
    const first = await brevoRoute.POST(brevoReq(brevoEvent("delivered", 3000)));
    expect(first.status).toBe(500);
    expect(messages.get(MSG_ID)!.status).toBe("accepted");
    const retry = await brevoRoute.POST(brevoReq(brevoEvent("delivered", 3000)));
    expect(retry.status).toBe(200);
    expect(messages.get(MSG_ID)!.status).toBe("delivered");
  });

  it("reconciles an 'unknown' send: the provider's own accept event settles it", async () => {
    messages.get(MSG_ID)!.status = "unknown";
    messages.get(MSG_ID)!.providerMessageId = null;
    await brevoRoute.POST(brevoReq(brevoEvent("request", 900)));
    expect(messages.get(MSG_ID)).toMatchObject({ status: "accepted", providerMessageId: "<brevo-1@relay>" });
  });
});

describe("opens and clicks", () => {
  it("stamp openedAt / clickedAt once, without touching the status", async () => {
    await brevoRoute.POST(brevoReq(brevoEvent("delivered", 1000)));
    await brevoRoute.POST(brevoReq(brevoEvent("opened", 2000)));
    await brevoRoute.POST(brevoReq(brevoEvent("opened", 3000)));
    const m = messages.get(MSG_ID)!;
    expect(m.status).toBe("delivered");
    expect(m.openedAt).toEqual(new Date(2000));
    expect(m.clickedAt ?? null).toBeNull();
  });

  it("a click also counts as an open the pixel missed", async () => {
    await brevoRoute.POST(brevoReq(brevoEvent("click", 5000)));
    const m = messages.get(MSG_ID)!;
    expect(m.clickedAt).toEqual(new Date(5000));
    expect(m.openedAt).toEqual(new Date(5000));
    expect(m.status).toBe("accepted");
  });

  it("are parsed for SES and Resend too", () => {
    expect(W.parseSesEvent("s1", { eventType: "Open", mail: { messageId: "g" } })?.kind).toBe("opened");
    expect(W.parseSesEvent("s2", { eventType: "Click", mail: { messageId: "g" } })?.kind).toBe("clicked");
    expect(W.parseResendDelivery("svix_1", { type: "email.clicked", data: { email_id: "e" } })?.kind).toBe("clicked");
  });

  it("never advance a status", () => {
    expect(W.advances("accepted", "opened")).toBe(false);
    expect(W.advances("accepted", "clicked")).toBe(false);
  });
});

describe("SES webhook route (via SNS)", () => {
  const TOPIC = "arn:aws:sns:ap-south-1:1:ses-events";
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  let fetched: string[] = [];
  let certOk = true;
  let snsId = 0;

  beforeEach(() => {
    fetched = [];
    certOk = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      fetched.push(url);
      if (url.endsWith(".pem")) return new Response(certOk ? pem : "", { status: certOk ? 200 : 503 });
      return new Response("<ok/>");
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function snsReq(message: unknown, over: Record<string, string> = {}, tamper: Record<string, string> = {}) {
    snsId += 1;
    const m = {
      Type: "Notification", MessageId: `sns-${snsId}`, TopicArn: TOPIC, Message: JSON.stringify(message),
      Timestamp: "2026-12-23T00:00:00.000Z", SignatureVersion: "2", Signature: "",
      SigningCertURL: "https://sns.ap-south-1.amazonaws.com/cert.pem", ...over,
    };
    m.Signature = crypto.createSign("RSA-SHA256").update(snsStringToSign(m)).sign(privateKey, "base64");
    return new NextRequest("https://clipiro.com/api/webhooks/ses", {
      method: "POST", headers: { "content-type": "text/plain; charset=UTF-8" }, body: JSON.stringify({ ...m, ...tamper }),
    });
  }
  const sesEvent = (eventType: string, extra: Record<string, unknown> = {}) => ({
    eventType,
    mail: { messageId: "ses-1", timestamp: "2026-12-23T00:00:00.000Z", destination: ["person@example.com"], tags: { msg: [MSG_ID] } },
    ...extra,
  });

  it("matches by the msg tag and marks the message delivered", async () => {
    const res = await sesRoute.POST(snsReq(sesEvent("Delivery", { delivery: { timestamp: "2026-12-23T00:00:05.000Z" } })));
    expect(await res.json()).toMatchObject({ applied: 1 });
    expect(messages.get(MSG_ID)).toMatchObject({ status: "delivered", deliveredAt: new Date("2026-12-23T00:00:05.000Z") });
  });

  it("suppresses on a permanent bounce and on a complaint", async () => {
    await sesRoute.POST(snsReq(sesEvent("Bounce", { bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: "person@example.com" }] } })));
    expect(messages.get(MSG_ID)!.status).toBe("bounced");
    await sesRoute.POST(snsReq(sesEvent("Complaint", { complaint: { complainedRecipients: [{ emailAddress: "person@example.com" }] } })));
    expect(messages.get(MSG_ID)!.status).toBe("complained");
    expect(suppressed).toEqual(["person@example.com", "person@example.com"]);
  });

  it("an out-of-office 'bounce' neither suppresses nor undoes a delivery", async () => {
    await sesRoute.POST(snsReq(sesEvent("Delivery")));
    await sesRoute.POST(snsReq(sesEvent("Bounce", { bounce: { bounceType: "Transient", bouncedRecipients: [{ emailAddress: "person@example.com" }] } })));
    expect(messages.get(MSG_ID)!.status).toBe("delivered");
    expect(suppressed).toHaveLength(0);
  });

  it("refuses a tampered message", async () => {
    const res = await sesRoute.POST(snsReq(sesEvent("Delivery"), {}, { Message: JSON.stringify(sesEvent("Complaint")) }));
    expect(res.status).toBe(401);
    expect(suppressed).toHaveLength(0);
  });

  it("refuses another topic, and a certificate not hosted by SNS, without fetching anything", async () => {
    expect((await sesRoute.POST(snsReq(sesEvent("Delivery"), { TopicArn: "arn:aws:sns:ap-south-1:2:evil" }))).status).toBe(401);
    for (const SigningCertURL of ["https://evil.com/cert.pem", "https://sns.ap-south-1.amazonaws.com.evil.com/cert.pem", "http://sns.ap-south-1.amazonaws.com/cert.pem"]) {
      expect((await sesRoute.POST(snsReq(sesEvent("Delivery"), { SigningCertURL }))).status).toBe(401);
    }
    expect(fetched).toHaveLength(0);
  });

  it("confirms the subscription only through an SNS URL", async () => {
    const SubscribeURL = "https://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription&Token=t";
    const res = await sesRoute.POST(snsReq("x", { Type: "SubscriptionConfirmation", Token: "t", SubscribeURL }));
    expect(await res.json()).toMatchObject({ subscribed: true });
    expect(fetched).toContain(SubscribeURL);
    expect((await sesRoute.POST(snsReq("x", { Type: "SubscriptionConfirmation", Token: "t", SubscribeURL: "https://evil.com/" }))).status).toBe(400);
    expect(fetched).not.toContain("https://evil.com/");
  });

  it("asks SNS to retry when the certificate can't be fetched", async () => {
    certOk = false;
    const res = await sesRoute.POST(snsReq(sesEvent("Delivery"), { SigningCertURL: "https://sns.ap-south-1.amazonaws.com/other.pem" }));
    expect(res.status).toBe(500);
  });

  it("acknowledges SES's plain-text test message", async () => {
    const res = await sesRoute.POST(snsReq(null, { Message: "Successfully validated SNS topic for Amazon SES event publishing." }));
    expect(await res.json()).toMatchObject({ ignored: true });
  });
});

describe("advances", () => {
  it("only moves forward", () => {
    expect(W.advances("accepted", "delivered")).toBe(true);
    expect(W.advances("delivered", "accepted")).toBe(false);
    expect(W.advances("delivered", "bounced")).toBe(true);
    expect(W.advances("bounced", "delivered")).toBe(false);
    expect(W.advances("delivered", "complained")).toBe(true);
    expect(W.advances("unknown", "accepted")).toBe(true);
  });
});
