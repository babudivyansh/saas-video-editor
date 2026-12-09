import { z } from "zod";
import { captionLookCreateRequest, captionLookResponse, captionLooksResponse, captionLookUpdateRequest, type CaptionLookCreate } from "../schemas/captionLooks";
import type { ApiClient } from "./client";

// /api/mobile/v1/caption-looks (CAP-005): the web's saved caption looks.
export function captionLooksApi(api: ApiClient) {
  return {
    list: () => api.request("/caption-looks", { schema: captionLooksResponse }),
    create: (b: CaptionLookCreate) => api.request("/caption-looks", { method: "POST", body: captionLookCreateRequest.parse(b), schema: captionLookResponse }),
    update: (id: string, b: Partial<CaptionLookCreate>) =>
      api.request(`/caption-looks/${encodeURIComponent(id)}`, { method: "PATCH", body: captionLookUpdateRequest.parse(b), schema: captionLookResponse }),
    remove: (id: string) => api.request(`/caption-looks/${encodeURIComponent(id)}`, { method: "DELETE", schema: z.object({ ok: z.literal(true) }) }),
  };
}
