// What people do around making clips, from their own browser. Clips made,
// failed and refunded are not repeated here: VideoJob already holds them.
// Never the words, pictures or facts someone typed.

export const STUDIO_MODES = ["clip", "long", "news"] as const;
export const STUDIO_ACTIONS = ["opened", "used", "blocked"] as const;
/** used: what was done with a finished video. blocked: what stopped a start. */
export const STUDIO_DETAILS = ["download", "captions", "editor", "again", "credits", "plan", "daily_limit", "policy", "paused", "other"] as const;

export interface VideoStudioEventMeta {
  action: (typeof STUDIO_ACTIONS)[number];
  mode: (typeof STUDIO_MODES)[number];
  detail?: (typeof STUDIO_DETAILS)[number];
}

/** The reason recorded for a refused start, from the error code the page got. */
export function blockedDetail(code: unknown): VideoStudioEventMeta["detail"] {
  switch (code) {
    case "insufficient_credits": return "credits";
    case "plan_required": return "plan";
    case "daily_limit": return "daily_limit";
    case "policy_blocked": case "account_paused": return "policy";
    case "paused": case "model_off": case "scan_down": return "paused";
    default: return "other";
  }
}
