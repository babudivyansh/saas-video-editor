import { NextRequest } from "next/server";
import { featureMaintenanceGate } from "@/lib/feature-maintenance";
import { featureForApiCall } from "@/lib/feature-maintenance-registry";
import { withCreditCap } from "@/lib/credit-cap";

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
  /** Sent as multipart instead of `body`: the tool routes that take an uploaded file. */
  form?: FormData;
  /** The most it may charge: the price on the card (lib/credit-cap.ts). */
  maxCredits?: number;
  /** And in Clip Minutes, for a route that charges those too. */
  maxMinutes?: number;
  /** Values for the route's [id] segments. */
  params?: Record<string, string>;
  search?: Record<string, string>;
}

export interface RouteAnswer {
  status: number;
  json: Record<string, unknown>;
  /** It tried to charge more than `maxCredits`, and was stopped before anything was taken. */
  overCap?: boolean;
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
  // A form sets its own content type, with the boundary.
  if (call.form) headers.delete("content-type");
  else headers.set("content-type", "application/json");
  const url = new URL(call.path, req.url);
  if (call.search) url.search = new URLSearchParams(call.search).toString();
  const body = method === "GET" ? undefined : call.form ?? (call.body === undefined ? undefined : JSON.stringify(call.body));
  const inner = new NextRequest(url, { method, headers, body });
  const run = async () => {
    const res = await handler(inner, call.params ? { params: Promise.resolve(call.params) } : undefined);
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  if (call.maxCredits === undefined) return run();
  const capped = await withCreditCap(call.maxCredits, run, call.maxMinutes);
  return capped.refused ? { ...capped.value, overCap: true } : capped.value;
}
