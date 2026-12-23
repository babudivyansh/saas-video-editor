import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { isSnsUrl, parseSnsMessage, verifySnsSignature } from "@/lib/email/router/sns";
import { applyAll, parseSesEvent } from "@/lib/email/router/webhooks";

// Amazon SES delivery events: SES configuration set → SNS topic → here.
//
// Accepted only when the message is signed by SNS AND comes from our topic
// (SES_SNS_TOPIC_ARN). Unset = every request refused. The topic is checked
// first, so a stranger's message never makes us fetch anything.
//
// The first message SNS sends is a SubscriptionConfirmation; opening its
// SubscribeURL is what turns the subscription on.
export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = JSON.parse(await req.text()); // SNS posts JSON as text/plain
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const sns = parseSnsMessage(raw);
  if (!sns) return NextResponse.json({ error: "Not an SNS message" }, { status: 400 });

  if (!env.SES_SNS_TOPIC_ARN || sns.TopicArn !== env.SES_SNS_TOPIC_ARN) {
    logger.warn("webhook:ses", "rejected (unknown topic, or SES_SNS_TOPIC_ARN not set)");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (!(await verifySnsSignature(sns))) {
      logger.warn("webhook:ses", "rejected (bad signature)");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (sns.Type === "SubscriptionConfirmation") {
      if (!isSnsUrl(sns.SubscribeURL)) return NextResponse.json({ error: "Bad SubscribeURL" }, { status: 400 });
      const r = await fetch(sns.SubscribeURL, { signal: AbortSignal.timeout(8000), redirect: "error" });
      if (!r.ok) throw new Error(`SNS subscription confirm failed: ${r.status}`);
      logger.info("webhook:ses", "SNS subscription confirmed");
      return NextResponse.json({ ok: true, subscribed: true });
    }
    if (sns.Type !== "Notification") return NextResponse.json({ ok: true, ignored: true });

    let body: unknown = null;
    try { body = JSON.parse(sns.Message); } catch { /* SES posts a plain-text test message on setup */ }
    const event = parseSesEvent(sns.MessageId, body);
    if (!event) return NextResponse.json({ ok: true, ignored: true });
    return NextResponse.json({ ok: true, ...(await applyAll([event], "webhook:ses")) });
  } catch (err) {
    logger.warn("webhook:ses", "processing failed; SNS will retry", err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
