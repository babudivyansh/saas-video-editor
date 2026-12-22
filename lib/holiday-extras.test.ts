import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

// The money-touching and time-window parts of the holiday extras: gift doors
// pay once and only on time, badges, the recap document, the limited caption
// styles, and who gets the unfinished-checkout email.

const db = {
  userEvent: { create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  user: { findUnique: vi.fn(), findFirst: vi.fn() },
  plan: { findMany: vi.fn() },
  purchase: { findFirst: vi.fn() },
  minuteTransaction: { findFirst: vi.fn() },
};
vi.mock("@/lib/prisma", () => ({ prisma: { ...db, $transaction: (fn: (tx: unknown) => unknown) => fn(db) } }));
const grantMinutes = vi.fn(async (..._a: unknown[]) => ({ total: 42 }));
const refreshMinuteCache = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/minutes", () => ({ grantMinutes: (...a: unknown[]) => grantMinutes(...a), refreshMinuteCache: (...a: unknown[]) => refreshMinuteCache(...a) }));
vi.mock("@/lib/request-client", () => ({ currentClient: () => "web" }));
const mail = vi.fn(async (..._a: unknown[]) => "sent");
vi.mock("@/lib/email", () => ({ sendHolidayCheckoutReminderEmail: (...a: unknown[]) => mail(...a) }));
const allowed = vi.fn(async (..._a: unknown[]) => true);
vi.mock("@/lib/notifications", () => ({ shouldSendCategory: (...a: unknown[]) => allowed(...a) }));

const { DOORS, GIFT_MINUTES_DAYS, isCalendarOpen, isDoorUnlocked, todaysDoor } = await import("./holiday-calendar");
const { openDoor } = await import("./holiday-gifts");
const { HOLIDAY_BADGES } = await import("./holiday-badges");
const { buildRecapDoc } = await import("./holiday-recap");
const { liveHolidaySale, offerFor, sendHolidayCheckoutReminders } = await import("./holiday-reminder");
const { validateDoc } = await import("./editor/types");
const { CAPTION_TEMPLATES, HOLIDAY_CAPTION_TEMPLATES, liveHolidayCaptionTemplates, resolveTemplateId } = await import("@clipiro/shared/caption-templates");

const ist = (s: string) => Date.parse(`${s}+05:30`);
const taken = () => new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });

beforeEach(() => {
  vi.clearAllMocks();
  db.userEvent.create.mockResolvedValue({});
  db.user.findUnique.mockResolvedValue({ bonusMinutesExpireAt: null });
  allowed.mockResolvedValue(true);
  mail.mockResolvedValue("sent");
});

describe("gift calendar", () => {
  it("has 14 consecutive days and gives 30 minutes in all", () => {
    expect(DOORS).toHaveLength(14);
    DOORS.slice(1).forEach((d, i) => expect(Date.parse(d.date) - Date.parse(DOORS[i].date)).toBe(86_400_000));
    expect(DOORS.reduce((t, d) => t + (d.minutes ?? 0), 0)).toBe(30);
    for (const d of DOORS) expect(d.minutes === undefined, d.date).toBe(d.kind !== "minutes");
    for (const d of DOORS) if (d.captionId) expect(HOLIDAY_CAPTION_TEMPLATES.some((t) => t.id === d.captionId)).toBe(true);
  });

  it("opens each door at midnight IST and closes after 5 January", () => {
    expect(isCalendarOpen(ist("2026-12-22T23:59:59"))).toBe(false);
    expect(todaysDoor(ist("2026-12-23T00:00:00"))).toBe(0);
    expect(isDoorUnlocked(2, ist("2026-12-24T23:59:59"))).toBe(false);
    expect(isDoorUnlocked(2, ist("2026-12-25T00:00:00"))).toBe(true);
    expect(isDoorUnlocked(2, ist("2027-01-05T23:59:59"))).toBe(true); // a missed door stays open
    expect(isDoorUnlocked(2, ist("2027-01-06T00:00:00"))).toBe(false);
  });

  it("grants the door's minutes once, as bonus minutes", async () => {
    const now = ist("2026-12-25T10:00:00");
    expect(await openDoor("u", "2026-12-25", now)).toEqual({ ok: true, already: false, minutes: 5 });
    expect(grantMinutes).toHaveBeenCalledWith(expect.objectContaining({
      userId: "u", bucket: "bonus", amount: 5, tx: db, bonusExpiresAt: new Date(now + GIFT_MINUTES_DAYS * 86_400_000),
    }));
    expect(refreshMinuteCache).toHaveBeenCalledWith("u", 42);

    grantMinutes.mockClear();
    db.userEvent.create.mockRejectedValueOnce(taken());
    expect(await openDoor("u", "2026-12-25", now)).toEqual({ ok: true, already: true, minutes: 5 });
    expect(grantMinutes).not.toHaveBeenCalled();
  });

  it("never shortens bonus minutes already held", async () => {
    const later = new Date("2027-06-01T00:00:00Z");
    db.user.findUnique.mockResolvedValue({ bonusMinutesExpireAt: later });
    await openDoor("u", "2026-12-25", ist("2026-12-25T10:00:00"));
    expect(grantMinutes).toHaveBeenCalledWith(expect.objectContaining({ bonusExpiresAt: later }));
  });

  it("refuses future and unknown doors, and grants nothing for a tip", async () => {
    const now = ist("2026-12-24T10:00:00");
    expect(await openDoor("u", "2026-12-25", now)).toEqual({ ok: false, why: "locked" });
    expect(await openDoor("u", "2026-12-31x", now)).toEqual({ ok: false, why: "unknown" });
    expect(db.userEvent.create).not.toHaveBeenCalled();
    expect(await openDoor("u", "2026-12-24", now)).toEqual({ ok: true, already: false, minutes: 0 });
    expect(grantMinutes).not.toHaveBeenCalled();
  });

  it("surfaces a failed grant instead of calling the door open", async () => {
    grantMinutes.mockRejectedValueOnce(new Error("db down"));
    await expect(openDoor("u", "2026-12-25", ist("2026-12-25T10:00:00"))).rejects.toThrow("db down");
  });
});

it("badge windows are the ones in their wording", () => {
  expect(HOLIDAY_BADGES.map((b) => [b.startsAt, b.endsAt])).toEqual([
    [ist("2026-12-23T00:00:00"), ist("2026-12-26T23:59:59")],
    [ist("2027-01-01T00:00:00"), ist("2027-01-05T23:59:59")],
  ]);
});

describe("holiday caption styles", () => {
  it("are offered only during the sales, but saved ids always resolve", () => {
    expect(CAPTION_TEMPLATES).toHaveLength(150);
    expect(liveHolidayCaptionTemplates(ist("2026-12-22T12:00:00"))).toHaveLength(0);
    expect(liveHolidayCaptionTemplates(ist("2026-12-30T12:00:00"))).toHaveLength(3);
    expect(liveHolidayCaptionTemplates(ist("2027-01-06T00:00:01"))).toHaveLength(0);
    for (const t of HOLIDAY_CAPTION_TEMPLATES) expect(resolveTemplateId(t.id)).toBe(t.id);
  });
});

describe("year recap", () => {
  let n = 0;
  const clip = (month: number, durationSec: number, aspectRatio = "9:16", title: string | null = "A very long title that will certainly need more than a single line") =>
    ({ assetId: `a${month}`, title, durationSec, aspectRatio, createdAt: new Date(Date.UTC(2026, month, 10)) });
  it.each(["xmas", "ny"] as const)("builds a valid %s project in year order", (season) => {
    const doc = buildRecapDoc([clip(8, 40), clip(1, 6), clip(4, 30, "16:9", null)], season, () => `id${n++}`);
    expect(validateDoc(doc)).toBeNull();
    expect(doc.tracks.video.map((v) => v.type === "video" && v.assetId)).toEqual(["a1", "a4", "a8"]);
    expect(doc.tracks.video.map((v) => [v.timelineStart, v.duration])).toEqual([[0, 6], [6, 10], [16, 10]]);
    const end = 26;
    for (const t of doc.tracks.text) expect(t.timelineStart + t.duration).toBeLessThanOrEqual(end + 0.001);
  });
  it("is valid for one very short clip", () => {
    expect(validateDoc(buildRecapDoc([clip(3, 1.2)], "ny", () => `id${n++}`))).toBeNull();
  });
});

describe("unfinished-checkout reminder", () => {
  const PACK = { slug: "min-300", name: "300 Clip Minutes", kind: "minute_pack", minutes: 300, monthlyMinutes: null, intervalMonths: null };
  const YEAR = { slug: "pro-12", name: "Pro", kind: "subscription", minutes: 0, monthlyMinutes: 300, intervalMonths: 12 };
  const now = new Date(ist("2026-12-24T12:00:00"));
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
  let events: { userId: string; meta: unknown; createdAt: Date }[];
  const started = (userId: string, h: number, plan = PACK.slug) => ({ userId, createdAt: hoursAgo(h), meta: { stage: "started", plan, placement: "pricing", currency: "INR" } });

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_RAZORPAY_NY26_OFFER_ID;
    events = [];
    db.userEvent.findMany.mockImplementation(async ({ where }: { where: { type?: string } }) => (where.type === "checkout" ? events : []));
    db.plan.findMany.mockResolvedValue([PACK, YEAR]);
    db.user.findFirst.mockResolvedValue({ email: "a@b.co", name: "A", subscriptionEndsAt: null, trialEndsAt: null, trialUsedAt: null });
    db.purchase.findFirst.mockResolvedValue(null);
    db.minuteTransaction.findFirst.mockResolvedValue(null);
  });

  it("writes once, 3 hours after an unfinished checkout", async () => {
    events = [started("late", 4), started("fresh", 1)];
    expect(await sendHolidayCheckoutReminders(now)).toBe(1);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0]).toEqual(["a@b.co", "late", "A", { sale: "xmas", what: "pack", name: PACK.name, minutes: 300 }, "checkout_reminder:late:xmas"]);
    expect(db.userEvent.create).toHaveBeenCalledBefore(mail);

    db.userEvent.create.mockRejectedValueOnce(taken()); // another run got there first
    expect(await sendHolidayCheckoutReminders(now)).toBe(0);
    expect(mail).toHaveBeenCalledTimes(1);
  });

  it("leaves buyers, trial starters, opted-out and still-trying people alone", async () => {
    events = [started("u", 5)];
    db.purchase.findFirst.mockResolvedValueOnce({ id: "p" });
    expect(await sendHolidayCheckoutReminders(now)).toBe(0);
    db.user.findFirst.mockResolvedValueOnce({ email: "a@b.co", name: "A", subscriptionEndsAt: null, trialEndsAt: hoursAgo(-60), trialUsedAt: hoursAgo(4) });
    expect(await sendHolidayCheckoutReminders(now)).toBe(0);
    allowed.mockResolvedValueOnce(false);
    expect(await sendHolidayCheckoutReminders(now)).toBe(0);
    events = [{ userId: "u", createdAt: hoursAgo(1), meta: { stage: "failed", plan: PACK.slug } }, started("u", 5)];
    expect(await sendHolidayCheckoutReminders(now)).toBe(0);
    expect(mail).not.toHaveBeenCalled();
  });

  it("frees the slot when the send failed", async () => {
    events = [started("u", 5)];
    mail.mockResolvedValueOnce("failed");
    expect(await sendHolidayCheckoutReminders(now)).toBe(0);
    expect(db.userEvent.deleteMany).toHaveBeenCalledWith({ where: { dedupeKey: "checkout_reminder:u:xmas" } });
  });

  it("does nothing outside a sale, in its last hour, or without the New Year offer", async () => {
    events = [started("u", 5)];
    expect(await sendHolidayCheckoutReminders(new Date(ist("2026-12-22T12:00:00")))).toBe(0);
    expect(await sendHolidayCheckoutReminders(new Date(ist("2026-12-26T23:30:00")))).toBe(0);
    expect(liveHolidaySale(ist("2026-12-28T12:00:00"))).toBeNull();
    process.env.NEXT_PUBLIC_RAZORPAY_NY26_OFFER_ID = "offer_x";
    expect(liveHolidaySale(ist("2026-12-28T12:00:00"))?.id).toBe("ny");
    expect(mail).not.toHaveBeenCalled();
  });

  it("only promises what that account would get", () => {
    const fresh = { paying: false, hadPlanBonus: false };
    expect(offerFor("xmas", {}, YEAR, fresh)).toMatchObject({ what: "plan", minutes: 300 });
    expect(offerFor("xmas", {}, YEAR, { paying: true, hadPlanBonus: false })).toBeNull();
    expect(offerFor("xmas", {}, YEAR, { paying: false, hadPlanBonus: true })).toBeNull();
    expect(offerFor("xmas", {}, { ...PACK, kind: "pack" }, fresh)).toBeNull(); // AI credits aren't doubled
    expect(offerFor("ny", { currency: "INR" }, YEAR, fresh)).toEqual({ sale: "ny", yearly: true });
    expect(offerFor("ny", { currency: "INR" }, { ...YEAR, intervalMonths: 1 }, fresh)).toEqual({ sale: "ny", yearly: false });
    expect(offerFor("ny", { currency: "USD" }, YEAR, fresh)).toBeNull();
    expect(offerFor("ny", { currency: "INR", trial: true }, YEAR, fresh)).toBeNull();
    expect(offerFor("ny", { currency: "INR" }, PACK, fresh)).toBeNull();
  });
});
