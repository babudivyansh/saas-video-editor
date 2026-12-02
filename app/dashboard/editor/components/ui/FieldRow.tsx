"use client";

// One property row (round 2, R3): a fixed label column and the control
// filling the rest, 32px tall, so every row lines up down the inspector.

import React from "react";

// `stretch`: the control fills the row (sliders) and the label takes a fixed
// column; otherwise the label takes the room and the control sits at the end.
export default function FieldRow({ label, children, stretch = false }: { label: string; children: React.ReactNode; stretch?: boolean }) {
  return (
    <label className="flex min-h-8 items-center gap-3 text-[12.5px] font-medium text-editor-text-muted">
      <span className={`${stretch ? "w-[38%] flex-shrink-0" : "min-w-0 flex-1"} truncate`} title={label}>
        {label}
      </span>
      <span className={`flex items-center justify-end ${stretch ? "min-w-0 flex-1" : "flex-shrink-0"}`}>{children}</span>
    </label>
  );
}
