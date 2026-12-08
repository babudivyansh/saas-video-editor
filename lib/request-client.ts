import { AsyncLocalStorage } from "node:async_hooks";
import type { NextRequest } from "next/server";

// Which client a request came from (ANL-T1): the Android app or the web.
// withMobileAuth (lib/mobile/http.ts) runs every signed-in app request inside
// runAsClient("android"), so code deep in the request (credits, projects, user
// events) can stamp the rows it creates without each call site passing it on.
// Anything outside such a scope is "web", the column's default.

export type RequestClient = "web" | "android";

const storage = new AsyncLocalStorage<RequestClient>();

export function runAsClient<T>(client: RequestClient, fn: () => T): T {
  return storage.run(client, fn);
}

export function currentClient(): RequestClient {
  return storage.getStore() ?? "web";
}

/** The app sends "Clipiro/<version> (Android …)" (apps/mobile/src/lib/api.ts USER_AGENT). */
export function clientOfRequest(req: Pick<NextRequest, "headers">): RequestClient {
  return /^Clipiro\//.test(req.headers.get("user-agent") ?? "") ? "android" : currentClient();
}
