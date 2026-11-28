// Runs one of the app's AI tool routes on a clip's file from the editor and
// returns the result's Asset (editor Phases 6-7). The tool routes take an
// uploaded file and answer with a job; the editor polls it, then fetches the
// new Asset so the clip can switch to it as one undo step.

import { clientAuthToken } from "@/lib/client-session";
import { registerAsset, type AssetRow } from "../panels/shared/assetData";

const auth = () => ({ Authorization: `Bearer ${clientAuthToken()}` });

export async function pollToolJob(path: string, jobId: string): Promise<Record<string, unknown>> {
  for (let i = 0; i < 300; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const res = await fetch(`${path}?jobId=${encodeURIComponent(jobId)}`, { headers: auth() });
    const data = (await res.json().catch(() => ({}))) as { status?: string; error?: string; meta?: Record<string, unknown> };
    if (data.status === "done") return data.meta ?? {};
    if (data.status === "error" || data.status === "cancelled" || !res.ok) throw new Error(data.error ?? "The job failed");
  }
  throw new Error("Timed out waiting for the result");
}

/** Sends `asset`'s file to a tool route as form field `field`, waits, and returns the new Asset id. */
export async function runToolOnAsset(path: string, asset: AssetRow, field = "file", extra: Record<string, string> = {}): Promise<string> {
  const blob = await fetch(asset.url).then((r) => {
    if (!r.ok) throw new Error("Couldn't read the clip's file");
    return r.blob();
  });
  const form = new FormData();
  form.append(field, new File([blob], asset.name, { type: asset.mimeType || blob.type }));
  form.append("idempotencyKey", crypto.randomUUID());
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  const res = await fetch(path, { method: "POST", headers: auth(), body: form });
  const data = (await res.json().catch(() => ({}))) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) throw new Error(data.error ?? "The tool failed");
  const meta = await pollToolJob(path, data.jobId);
  const assetId = typeof meta.assetId === "string" ? meta.assetId : null;
  if (!assetId) throw new Error("The result wasn't saved");
  const row = await fetch(`/api/assets/${assetId}`, { headers: auth() }).then((r) => r.json()).catch(() => null);
  if (row?.asset) registerAsset(row.asset as AssetRow);
  return assetId;
}
