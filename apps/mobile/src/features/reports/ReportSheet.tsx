// screen: BN-ReportSheet (UI/UX plan §4.5, SEC-T3)
//
// "Report this result" for any AI output: Play's AI-generated content policy
// wants it reachable in at most two taps without leaving the app. One sheet
// for the whole app, opened with openReport() from any entry point (AI
// assets, tool results, the clip sheet, a long-press on an Assistant reply).

import { ApiError, NetworkError, REPORT_REASONS, type ReportReason, type ReportTargetKind } from "@clipiro/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import { create } from "zustand";
import { BottomSheet, Button, OptionList, TextField, useToast } from "@/components";
import { reports } from "@/lib/api";
import { text } from "@/theme";
import { track } from "@/lib/analytics";

export type ReportTarget = { kind: ReportTargetKind; id: string; /** What it is, for TalkBack ("AI image", "Clip"…). */ label: string };

const useReportStore = create<{ target: ReportTarget | null; set: (t: ReportTarget | null) => void }>((set) => ({
  target: null,
  set: (target) => set({ target }),
}));

/** Opens the report sheet for one AI result. */
export const openReport = (target: ReportTarget) => useReportStore.getState().set(target);

/** Mounted once, in the root layout. */
export function ReportSheetHost() {
  const target = useReportStore((s) => s.target);
  const close = () => useReportStore.getState().set(null);
  // Keyed by target so each report starts blank.
  return <ReportSheet key={target ? `${target.kind}:${target.id}` : "none"} target={target} onClose={close} />;
}

function ReportSheet({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!target || !reason) return;
    setBusy(true);
    setError(undefined);
    try {
      await reports.send({ targetKind: target.kind, targetId: target.id, reason, note: note.trim() || undefined });
      onClose();
      track("report_sent");
      toast("Report sent. Thanks, we’ll take a look.", "success");
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 429
          ? "You’ve sent a lot of reports today. Try again tomorrow."
          : e instanceof ApiError || e instanceof NetworkError
            ? e.message
            : "Couldn’t send the report. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={!!target} onClose={onClose} title="Report this result">
      <View style={{ gap: 16 }}>
        <Text style={text.caption}>Tell us what’s wrong with this {target?.label.toLowerCase() ?? "result"}. Our team reviews every report.</Text>
        <OptionList accessibilityLabel="What’s wrong" options={REPORT_REASONS} value={reason} onChange={setReason} />
        <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="Anything that helps us review it" maxLength={500} multiline error={error} />
        <Button label="Send report" fullWidth onPress={() => void send()} disabled={!reason} loading={busy} />
      </View>
    </BottomSheet>
  );
}
