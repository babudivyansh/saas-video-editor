import { NextResponse } from "next/server";
import { z } from "zod";
import { auditAdminAction, auditIp } from "@/lib/admin/audit";
import { parseBody, withAdmin } from "@/lib/admin/api";
import { ASSISTANT_SWITCHES, ASSISTANT_SWITCH_IDS, getAssistantSwitches, rolloutSchema, setAssistantSwitch, type SwitchMap } from "@/lib/assistant/switches";

// Clipiro AI's switches (admin Ops → Flags): off, admins only, a share of
// users, or everyone. The store and the check are lib/assistant/switches.ts.

const rows = (map: SwitchMap) => ASSISTANT_SWITCH_IDS.map((id) => ({ id, label: ASSISTANT_SWITCHES[id].label, detail: ASSISTANT_SWITCHES[id].detail, rollout: map[id] }));

export const GET = withAdmin(async () => NextResponse.json({ switches: rows(await getAssistantSwitches()) }));

const patchSchema = z.object({ id: z.enum(ASSISTANT_SWITCH_IDS), rollout: rolloutSchema }).strict();

export const PATCH = withAdmin(async (req, { admin }) => {
  const { id, rollout } = await parseBody(req, patchSchema);
  const before = (await getAssistantSwitches())[id];
  const map = await setAssistantSwitch(id, rollout);
  await auditAdminAction(admin.userId, "assistant_switch.updated", id, { before, after: rollout, ip: auditIp(req) });
  return NextResponse.json({ switches: rows(map) });
});
