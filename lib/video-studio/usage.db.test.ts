import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { blockedDetail } from "./events";
import { studioUsage } from "./usage";

const run = process.env.DATABASE_URL ? describe : describe.skip;
run("Video Studio usage report", () => {
  const ids: string[] = [];
  const now = new Date("2031-05-10T12:00:00Z");
  const at = (h: number) => new Date(now.getTime() - h * 3_600_000);
  beforeAll(async () => {
    for (let i = 0; i < 2; i++) ids.push((await prisma.user.create({ data: { email: `vs-usage-${randomUUID()}@example.com`, passwordHash: "x" } })).id);
    const event = (userId: string, meta: object, h: number) => prisma.userEvent.create({ data: { userId, type: "video_studio", meta, createdAt: at(h) } });
    await event(ids[0], { action: "opened", mode: "clip" }, 20);
    await event(ids[0], { action: "blocked", mode: "clip", detail: "credits" }, 19);
    await event(ids[1], { action: "opened", mode: "clip" }, 20);
    await event(ids[1], { action: "blocked", mode: "long", detail: "plan" }, 19);
    await event(ids[1], { action: "used", mode: "clip", detail: "download" }, 18);
    await prisma.purchase.create({ data: { id: `pay_${randomUUID()}`, userId: ids[0], amountInPaise: 100, credits: 0, createdAt: at(10) } });
  });
  afterAll(async () => { await prisma.purchase.deleteMany({ where: { userId: { in: ids } } }); await prisma.user.deleteMany({ where: { id: { in: ids } } }); });
  it("counts people once, and who paid after being stopped", async () => {
    const u = await studioUsage(1, now);
    expect(u).toMatchObject({ opened: 2, hitPaywall: 2, paidAfter: 1 });
    expect(u.counts).toContainEqual({ action: "used", detail: "download", count: 1 });
  });
});
describe("blockedDetail", () => {
  it("names the reason, and never throws on an unknown one", () => {
    expect(blockedDetail("insufficient_credits")).toBe("credits");
    expect(blockedDetail("policy_blocked")).toBe("policy");
    expect(blockedDetail(undefined)).toBe("other");
  });
});
