import { ApiError, NetworkError } from "@clipiro/shared";
import * as api from "@/lib/api";
import { startJob } from "@/lib/startJob";

// QA-T5 replay: a paid start whose answer was lost keeps its idempotency key,
// so tapping again can't charge twice; any server answer ends it.

const start = jest.spyOn(api.jobs, "start");
const keys = () => start.mock.calls.map(([b]) => (b as { idempotencyKey?: string }).idempotencyKey);
const req = { type: "background-remover" as const, assetId: "a1" };

beforeEach(() => start.mockReset());

it("reuses the key after a lost answer, then starts fresh once the server answered", async () => {
  start.mockRejectedValueOnce(new NetworkError(new Error("offline")));
  await expect(startJob(req)).rejects.toBeInstanceOf(NetworkError);
  start.mockResolvedValueOnce({ jobId: "gen_1" });
  await expect(startJob(req)).resolves.toEqual({ jobId: "gen_1" });
  start.mockResolvedValueOnce({ jobId: "gen_2" });
  await startJob(req);
  const [a, b, c] = keys();
  expect(a).toMatch(/^m-/);
  expect(b).toBe(a);
  expect(c).not.toBe(a);
});

it("starts fresh for a different request, or after a refusal", async () => {
  start.mockRejectedValueOnce(new NetworkError(new Error("offline")));
  await expect(startJob(req)).rejects.toThrow();
  start.mockResolvedValueOnce({ jobId: "gen_3" });
  await startJob({ ...req, assetId: "a2" });
  start.mockRejectedValueOnce(new ApiError(402, { error: "insufficient_credits" }));
  await expect(startJob(req)).rejects.toBeInstanceOf(ApiError);
  start.mockResolvedValueOnce({ jobId: "gen_4" });
  await startJob(req);
  const [a, b, c, d] = keys();
  expect(new Set([a, b, c, d]).size).toBe(4);
});
