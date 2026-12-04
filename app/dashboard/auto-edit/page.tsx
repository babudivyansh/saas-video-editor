import { Suspense } from "react";
import { AutoEditFlow } from "./AutoEditFlow";

// Auto Edit (PRD "AI Auto-Edit", UI A+): pick a style → the AI edits → the
// finished video. ?asset=<id> preselects a library video; ?project=<id>
// reopens a run in progress or a finished edit.
//
// Open to everyone to look around. Until lib/auto-edit/launch.ts flips, the
// edit actions show a "Coming soon" popup to everyone but admins (and the API
// refuses them), so only admins can actually run an edit.
export default function AutoEditPage() {
  return (
    <Suspense fallback={null}>
      <AutoEditFlow />
    </Suspense>
  );
}
