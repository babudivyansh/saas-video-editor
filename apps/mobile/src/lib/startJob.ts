import { NetworkError, type StartJobRequest } from "@clipiro/shared";
import { jobs } from "@/lib/api";

// A paid start whose answer never arrived (the connection dropped after the
// server charged) keeps its idempotency key: sending the same request again
// reuses it, and the server answers with the first job instead of charging
// twice (QA-T5 replay). Any answer from the server, or a different request,
// gets a fresh key.

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type PaidStart = DistributiveOmit<Exclude<StartJobRequest, { type: "export" }>, "idempotencyKey">;

export const newKey = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

let unanswered: { body: string; key: string } | null = null;

/** jobs.start for anything that charges, with an idempotency key that survives a lost answer. */
export async function startJob(req: PaidStart): Promise<{ jobId: string }> {
  const body = JSON.stringify(req);
  const key = unanswered?.body === body ? unanswered.key : newKey();
  unanswered = null;
  try {
    return await jobs.start({ ...req, idempotencyKey: key } as StartJobRequest);
  } catch (e) {
    if (e instanceof NetworkError) unanswered = { body, key };
    throw e;
  }
}
