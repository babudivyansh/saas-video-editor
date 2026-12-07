import { Icon, type IconName } from "./icons";

const STEPS: { label: string; icon: IconName }[] = [
  { label: "Drop", icon: "upload" },
  { label: "Plan", icon: "plan" },
  { label: "Edit", icon: "spark" },
  { label: "Done", icon: "check" },
];

/** Drop → Plan → Edit → Done. `step` past the last one marks them all done. */
export function Stepper({ step }: { step: number }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap items-center gap-1.5">
      {STEPS.map((s, i) => {
        const done = i < step, on = i === step;
        return (
          <li key={s.label} aria-current={on ? "step" : undefined} className="flex items-center gap-1.5">
            <span className={`flex h-8 items-center gap-1.5 rounded-full border pl-2 pr-3 text-xs font-semibold ${done ? "border-emerald-bright bg-emerald-bright text-canvas" : on ? "border-emerald-bright bg-tint-emerald text-fg" : "border-line-strong text-fg-subtle"}`}>
              <Icon name={done ? "check" : s.icon} className="h-3.5 w-3.5" strokeWidth={2.2} />
              {s.label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
            {i < STEPS.length - 1 && <span aria-hidden className={`h-0.5 w-5 rounded ${done ? "bg-emerald-bright" : "bg-line-strong"}`} />}
          </li>
        );
      })}
    </ol>
  );
}
