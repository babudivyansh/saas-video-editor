import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, withApi } from "@/lib/api-handler";
import { isCalendarOpen } from "@/lib/holiday-calendar";
import { openDoor, openedDoors } from "@/lib/holiday-gifts";
import { withRateLimit } from "@/lib/with-rate-limit";

// The gift calendar on dashboard Home. The server's clock decides which doors
// are open and lib/holiday-calendar.ts decides what is in them; the browser
// only says which door was clicked.

export const GET = withApi(async (_req, { auth }) =>
  NextResponse.json({ live: isCalendarOpen(), now: Date.now(), opened: await openedDoors(auth.userId) }),
);

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export const POST = withRateLimit(
  withApi(async (req: NextRequest, { auth }) => {
    const { date } = await parseBody(req, Body);
    const r = await openDoor(auth.userId, date);
    if (!r.ok) {
      return r.why === "unknown"
        ? NextResponse.json({ error: "No such door" }, { status: 404 })
        : NextResponse.json({ error: "That door isn't open yet" }, { status: 403 });
    }
    return NextResponse.json({ date, already: r.already, minutes: r.minutes });
  }),
  { limit: 30, windowSec: 60, keyBy: "user", name: "holiday:calendar" },
);
