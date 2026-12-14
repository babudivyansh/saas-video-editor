import { NextRequest } from "next/server";
import { featureMaintenanceGate } from "@/lib/feature-maintenance";
import { featureForApiCall } from "@/lib/feature-maintenance-registry";

// Lets an assistant tool run one of the web's own API routes, so the tool gets
// that route's validation, prices, plan limits, charges and refunds instead of
// a copy of them.
//
// Not lib/mobile/http.ts's callWeb, for two reasons. callWeb drops the cookie
// (the app signs in with a Bearer token), and the web's only credential IS the
// cookie. And nothing called this way passes through proxy.ts, so that
// route's maintenance switch is applied here.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- web handlers each type their own params
type RouteHandler = (req: NextRequest, ctx?: any) => Promise<Response>;

export interface RouteCall {
  /** The route's own path with ids filled in, e.g. `/api/projects/abc`. Must match the handler. */
  path: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Values for the route's [id] segments. */
  params?: Record<string, string>;
  search?: Record<string, string>;
}

export interface RouteAnswer {
  status: number;
  json: Record<string, unknown>;
}

/**
 * `req` is the person's own request: its session, origin and IP carry over, so
 * the route signs in the same person, makes the same cross-site check and
 * counts against the same rate limits as if their browser had called it.
 */
export async function callRoute(handler: RouteHandler, req: NextRequest, call: RouteCall): Promise<RouteAnswer> {
  const method = call.method ?? "POST";
  const feature = featureForApiCall(call.path, method);
  const refused = feature ? await featureMaintenanceGate(req, feature.id) : null;
  if (refused) return { status: refused.status, json: (await refused.json()) as Record<string, unknown> };

  const headers = new Headers(req.headers);
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  headers.set("content-type", "application/json");
  const url = new URL(call.path, req.url);
  if (call.search) url.search = new URLSearchParams(call.search).toString();
  const inner = new NextRequest(url, { method, headers, body: method === "GET" || call.body === undefined ? undefined : JSON.stringify(call.body) });
  const res = await handler(inner, call.params ? { params: Promise.resolve(call.params) } : undefined);
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}
