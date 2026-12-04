"use client";

// What /dashboard/auto-edit shows until Auto Edit launches (lib/auto-edit/launch.ts):
// what it will do, in the same words as Home's "Auto-edit footage" tab.

import { useTranslations } from "next-intl";
import { Button } from "@/app/components/ui/Button";
import { AUTO_EDIT_POLISH, PolishIcon } from "@/app/components/dashboard/autoEditPolish";

export function AutoEditComingSoon() {
  const t = useTranslations("Dashboard.home.autoEdit");
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col items-center px-4 py-16 text-center sm:px-6">
      <span className="rounded-full border border-emerald-bright/40 bg-tint-emerald px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-bright">
        {t("soon")}
      </span>
      <h1 className="mt-4 text-[28px] font-bold leading-tight text-fg sm:text-[34px]">{t("pageTitle")}</h1>
      <p className="mt-3 max-w-[520px] text-[15px] leading-relaxed text-fg-muted">{t("pageBody")}</p>
      <ul className="mt-7 flex flex-wrap justify-center gap-2">
        {AUTO_EDIT_POLISH.map((p) => (
          <li key={p} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-sm text-fg-muted">
            <PolishIcon name={p} />
            {t(`polish.${p}`)}
          </li>
        ))}
      </ul>
      <div className="mt-9 flex flex-wrap justify-center gap-2.5">
        <Button href="/dashboard">{t("clipInstead")}</Button>
        <Button href="/dashboard/editor" variant="secondary">{t("openEditor")}</Button>
      </div>
    </div>
  );
}
