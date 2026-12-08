import { autoEditInfoSchema, autoEditStartRequest, autoEditStartResponse, autoEditStatusSchema, type AutoEditStartRequest } from "../schemas/autoEdit";
import type { ApiClient } from "./client";

// /api/mobile/v1/auto-edit (TOOL-T4).
export function autoEditApi(api: ApiClient) {
  return {
    /** Templates, prices, length limits, and whether Auto Edit is open to this person. */
    info: () => api.request("/auto-edit", { schema: autoEditInfoSchema }),
    start: (b: AutoEditStartRequest) => api.request("/auto-edit", { method: "POST", body: autoEditStartRequest.parse(b), schema: autoEditStartResponse }),
    status: (projectId: string) => api.request(`/auto-edit/${encodeURIComponent(projectId)}`, { schema: autoEditStatusSchema }),
  };
}
