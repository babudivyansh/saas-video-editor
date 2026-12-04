// Auto Edit's launch switch. Until it is flipped, Auto Edit is "Coming soon"
// everywhere a user sees it (Home's launch box tab, the AI Tools hub card,
// /dashboard/auto-edit) and its API refuses to start or tweak an edit — except
// for admins, so it can be tested on production before launch.
//
// Launch = set AUTO_EDIT_LIVE to true (the Coming-soon surfaces then turn into
// the real entry points). Pure and client-safe: no server imports here.

export const AUTO_EDIT_LIVE = false;

/** Whether this user may use Auto Edit right now. */
export function autoEditOpenTo(role: string | null | undefined): boolean {
  return AUTO_EDIT_LIVE || role === "ADMIN";
}

export const AUTO_EDIT_COMING_SOON_MESSAGE = "Auto Edit is coming soon. We'll let you know when it's ready.";
