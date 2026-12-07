import { contentReportRequest, contentReportResponse, type ContentReportRequest } from "../schemas/reports";
import type { ApiClient } from "./client";

// /api/mobile/v1/reports: report an AI result (SEC-T3).
export function reportsApi(api: ApiClient) {
  return {
    send: (body: ContentReportRequest) => api.request("/reports", { method: "POST", body: contentReportRequest.parse(body), schema: contentReportResponse }),
  };
}
