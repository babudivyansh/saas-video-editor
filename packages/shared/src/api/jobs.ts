import { cancelJobResponse, jobFinished, jobSchema, startJobRequest, startJobResponse, type Job, type StartJobRequest } from "../schemas/jobs";
import type { ApiClient } from "./client";

// /api/mobile/v1/jobs: start AutoClip runs, exports and AI tool jobs, then poll.
export function jobsApi(api: ApiClient) {
  // v=2: this app knows the "cancelled" and "expired" statuses.
  const get = (id: string) => api.request(`/jobs/${encodeURIComponent(id)}?v=2`, { schema: jobSchema });
  return {
    start: (b: StartJobRequest) => api.request("/jobs", { method: "POST", body: startJobRequest.parse(b), schema: startJobResponse }),
    get,
    /** Stops an AI tool job that hasn't finished; its credits are refunded. */
    cancel: (id: string) => api.request(`/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {}, schema: cancelJobResponse }),
    /**
     * Polls until the job has finished (done, failed, cancelled or expired), reporting progress on the way.
     * Rejects if `signal` aborts (the screen closed); the job keeps running.
     */
    async waitFor(id: string, o: { onProgress?: (job: Job) => void; intervalMs?: number; signal?: AbortSignal } = {}): Promise<Job> {
      for (;;) {
        if (o.signal?.aborted) throw o.signal.reason ?? new Error("aborted");
        const job = await get(id);
        o.onProgress?.(job);
        if (jobFinished(job.status)) return job;
        await new Promise((r) => setTimeout(r, o.intervalMs ?? 3000));
      }
    },
  };
}
