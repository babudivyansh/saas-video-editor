import { z } from "zod";
import {
  clipDetailSchema,
  clipPatchRequest,
  clipsPageSchema,
  downloadLinkSchema,
  projectDetailSchema,
  projectsPageSchema,
  renameRequest,
  bulkDeleteRequest,
  bulkDeleteResponse,
  clipCollectionSchema,
  collectionClipsRequest,
  collectionDetailSchema,
  collectionNameRequest,
  collectionsResponse,
  type ClipListOptions,
  type ProjectListOptions, clipDubSchema, clipDubsResponse, clipLayoutRequest, startDubRequest, type ClipLayout } from "../schemas/projects";
import type { ApiClient } from "./client";

const ok = z.object({ ok: z.literal(true) });
const qs = (p: Record<string, string | null | undefined | false>) => {
  const s = Object.entries(p)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`)
    .join("&");
  return s ? `?${s}` : "";
};

// /api/mobile/v1/projects and /clips.
export function projectsApi(api: ApiClient) {
  return {
    list: (o: ProjectListOptions = {}) =>
      api.request(`/projects${qs({ q: o.q?.trim(), sort: o.sort, drafts: o.drafts && "1", status: o.status, cursor: o.cursor })}`, { schema: projectsPageSchema }),
    get: (id: string) => api.request(`/projects/${encodeURIComponent(id)}`, { schema: projectDetailSchema }),
    /** Re-renders the clip in another layout (AUTO-T5): free, within the web's daily re-render limit. */
    setLayout: (clipId: string, layout: ClipLayout) =>
      api.request(`/clips/${encodeURIComponent(clipId)}/layout`, { method: "POST", body: clipLayoutRequest.parse({ layout }), schema: clipDetailSchema }),
    /** A clip's dubs, the languages and this clip's price (TOOL-T1). */
    dubs: (clipId: string) => api.request(`/clips/${encodeURIComponent(clipId)}/dubs`, { schema: clipDubsResponse }),
    /** Starts a dub (Pro and up; charged per minute, refunded if it fails). */
    dub: (clipId: string, targetLang: string) =>
      api.request(`/clips/${encodeURIComponent(clipId)}/dubs`, { method: "POST", body: startDubRequest.parse({ targetLang }), schema: clipDubSchema }),
    rename: (id: string, b: z.input<typeof renameRequest>) =>
      api.request(`/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: renameRequest.parse(b), schema: projectDetailSchema }),
    /** A second, independent copy of an editor project (PROJ-004). */
    duplicate: (id: string) => api.request(`/projects/${encodeURIComponent(id)}/duplicate`, { method: "POST", body: {}, schema: z.object({ projectId: z.string() }) }),
    remove: (id: string) => api.request(`/projects/${encodeURIComponent(id)}`, { method: "DELETE", schema: ok }),
    /** Several projects at once (up to MAX_BULK). */
    removeMany: (ids: string[]) => api.request("/projects/delete", { method: "POST", body: bulkDeleteRequest.parse({ ids }), schema: bulkDeleteResponse }),
    clips: (o: ClipListOptions = {}) =>
      api.request(`/clips${qs({ aspect: o.aspect, favorites: o.favorites && "1", q: o.q?.trim(), cursor: o.cursor })}`, { schema: clipsPageSchema }),
    clip: (id: string) => api.request(`/clips/${encodeURIComponent(id)}`, { schema: clipDetailSchema }),
    updateClip: (id: string, b: z.input<typeof clipPatchRequest>) =>
      api.request(`/clips/${encodeURIComponent(id)}`, { method: "PATCH", body: clipPatchRequest.parse(b), schema: clipDetailSchema }),
    removeClip: (id: string) => api.request(`/clips/${encodeURIComponent(id)}`, { method: "DELETE", schema: ok }),
    /** Several clips at once; ones still rendering are skipped (`skipped`). */
    removeClips: (ids: string[]) => api.request("/clips/delete", { method: "POST", body: bulkDeleteRequest.parse({ ids }), schema: bulkDeleteResponse }),
    retryClip: (id: string) => api.request(`/clips/${encodeURIComponent(id)}/retry`, { method: "POST", body: {}, schema: clipDetailSchema }),
    // Collections (PROJ-006): the web's, so both show the same sets.
    collections: () => api.request("/collections", { schema: collectionsResponse }),
    collection: (id: string) => api.request(`/collections/${encodeURIComponent(id)}`, { schema: collectionDetailSchema }),
    createCollection: (name: string) => api.request("/collections", { method: "POST", body: collectionNameRequest.parse({ name }), schema: clipCollectionSchema }),
    renameCollection: (id: string, name: string) => api.request(`/collections/${encodeURIComponent(id)}`, { method: "PATCH", body: collectionNameRequest.parse({ name }), schema: ok }),
    removeCollection: (id: string) => api.request(`/collections/${encodeURIComponent(id)}`, { method: "DELETE", schema: ok }),
    addToCollection: (id: string, clipIds: string[]) =>
      api.request(`/collections/${encodeURIComponent(id)}/clips`, { method: "POST", body: collectionClipsRequest.parse({ clipIds }), schema: ok }),
    removeFromCollection: (id: string, clipIds: string[]) =>
      api.request(`/collections/${encodeURIComponent(id)}/clips`, { method: "DELETE", body: collectionClipsRequest.parse({ clipIds }), schema: ok }),
    downloadLink: (id: string) => api.request(`/clips/${encodeURIComponent(id)}/download`, { schema: downloadLinkSchema }),
  };
}
