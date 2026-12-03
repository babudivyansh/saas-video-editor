import { Suspense } from "react";
import { AutoEditFlow } from "./AutoEditFlow";

// Auto Edit (PRD "AI Auto-Edit", UI A+): pick a style → the AI edits → the
// finished video. ?asset=<id> preselects a library video (Home's launch box
// links here); ?project=<id> reopens a run in progress or a finished edit.
export default function AutoEditPage() {
  return (
    <Suspense fallback={null}>
      <AutoEditFlow />
    </Suspense>
  );
}
