"use client";

// The popup a non-admin gets when they try to USE Auto Edit before it
// launches (lib/auto-edit/launch.ts). The page itself is open to everyone so
// people can look around the real interface; only the edit actions (upload,
// pick from Assets, "Edit my video", quick tweaks) stop here.

import { useTranslations } from "next-intl";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { AUTO_EDIT_POLISH, PolishIcon, WandIcon } from "@/app/components/dashboard/autoEditPolish";

export function AutoEditComingSoon({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("Dashboard.home.autoEdit");
  return (
    <Modal open={open} onClose={onClose} ariaLabel={t("soonTitle")} maxWidth="max-w-md">
      <div className="flex flex-col items-center px-1 py-2 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-tint-emerald text-emerald-bright">
          <WandIcon className="h-7 w-7" />
        </span>
        <span className="mt-4 rounded-full border border-emerald-bright/40 bg-tint-emerald px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-bright">
          {t("soon")}
        </span>
        <h2 className="mt-3 text-xl font-bold text-fg">{t("soonTitle")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t("soonBody")}</p>
        <ul className="mt-5 flex flex-wrap justify-center gap-2">
          {AUTO_EDIT_POLISH.map((p) => (
            <li key={p} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-[13px] text-fg-muted">
              <PolishIcon name={p} />
              {t(`polish.${p}`)}
            </li>
          ))}
        </ul>
        <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <Button type="button" onClick={onClose}>{t("gotIt")}</Button>
          <Button href="/dashboard" variant="secondary">{t("clipInstead")}</Button>
        </div>
      </div>
    </Modal>
  );
}
