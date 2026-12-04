"use client";

import { Suspense } from "react";
import { useAuth } from "@/app/components/AuthContext";
import { autoEditOpenTo } from "@/lib/auto-edit/launch";
import { AutoEditFlow } from "./AutoEditFlow";
import { AutoEditComingSoon } from "./AutoEditComingSoon";

// Auto Edit (PRD "AI Auto-Edit", UI A+): pick a style → the AI edits → the
// finished video. ?asset=<id> preselects a library video; ?project=<id>
// reopens a run in progress or a finished edit.
//
// Coming soon until lib/auto-edit/launch.ts flips: everyone but admins sees
// the Coming-soon page (the API refuses them too).
export default function AutoEditPage() {
  const { user } = useAuth();
  if (!autoEditOpenTo(user?.role)) return <AutoEditComingSoon />;
  return (
    <Suspense fallback={null}>
      <AutoEditFlow />
    </Suspense>
  );
}
