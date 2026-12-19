import { beforeEach, describe, expect, it, vi } from "vitest";

const purchaseCount = vi.fn(async () => 1);
const failedRuns = vi.fn(async (): Promise<{ failureReason: string | null }[]> => []);
const reportCount = vi.fn(async (_a: { where: { userId?: string } }) => 0);
vi.mock("@/lib/prisma", () => ({
  prisma: {
    purchase: { count: purchaseCount, findUnique: vi.fn(async () => ({ userId: "u1", amountInPaise: 79900, currency: "INR" })) },
    user: { findUnique: vi.fn(async () => ({ email: "payer@x.co", plan: { name: "Creator" } })) },
    project: { findMany: failedRuns },
    contentReport: { count: reportCount },
  },
}));
const claimed = new Set<string>();
vi.mock("@/lib/redis", () => ({
  redis: {
    setNx: vi.fn(async (k: string) => {
      if (claimed.has(k)) return false;
      claimed.add(k);
      return true;
    }),
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const sendAdminStaffAlertEmail = vi.fn(async (_to: string, _d: { title: string }) => ({ status: "sent", channel: "resend", messageId: "m" }));
vi.mock("@/lib/email", () => ({ sendAdminStaffAlertEmail }));
let moneyAlerts = true;
vi.mock("@/lib/admin/signup-alerts", () => ({
  getSignupAlertSettings: vi.fn(async () => ({ signupMode: "daily", moneyAlerts, recipients: [], mutedAdmins: [] })),
  signupAlertRecipients: vi.fn(async () => ["a1@clipiro.com"]),
  sendToEach: async (to: string[], _tag: string, send: (a: string) => Promise<unknown>) => Promise.all(to.map(send)),
}));

const { alertIfFirstPayment, alertRefund, alertRenewalFailed, alertStorageAuthFailure, isStorageAuthError, noteAutoClipFailure, noteContentReport, REPORT_FLOOD_THRESHOLD } = await import("./staff-alerts");
const titles = () => sendAdminStaffAlertEmail.mock.calls.map((c) => c[1].title);

beforeEach(() => {
  vi.clearAllMocks();
  claimed.clear();
  moneyAlerts = true;
});

describe("staff alerts", () => {
  it("alerts on a user's first paid purchase, once", async () => {
    await alertIfFirstPayment({ userId: "u1", paymentId: "pay_1", amountInPaise: 79900, currency: "INR" });
    await alertIfFirstPayment({ userId: "u1", paymentId: "pay_1", amountInPaise: 79900, currency: "INR" });
    expect(titles()).toEqual(["First payment: payer@x.co"]);
  });

  it("stays quiet for a repeat payment", async () => {
    purchaseCount.mockResolvedValueOnce(2);
    await alertIfFirstPayment({ userId: "u1", paymentId: "pay_2", amountInPaise: 79900 });
    expect(sendAdminStaffAlertEmail).not.toHaveBeenCalled();
  });

  it("sends nothing when money alerts are off", async () => {
    moneyAlerts = false;
    await alertRenewalFailed({ subscriptionId: "sub_1", userId: "u1", reason: "card declined" });
    expect(sendAdminStaffAlertEmail).not.toHaveBeenCalled();
  });

  // Razorpay sends refund.processed AND payment.refunded for one refund.
  it("sends one email per refund id", async () => {
    await alertRefund({ paymentId: "pay_1", refundId: "rfnd_1", partial: false });
    await alertRefund({ paymentId: "pay_1", refundId: "rfnd_1", partial: false });
    expect(titles()).toEqual(["Refund: payer@x.co"]);
  });

  it("flags a burst of AutoClip failures, not a single one", async () => {
    failedRuns.mockResolvedValueOnce([{ failureReason: "x" }]);
    await noteAutoClipFailure();
    expect(sendAdminStaffAlertEmail).not.toHaveBeenCalled();

    failedRuns.mockResolvedValue([{ failureReason: "download" }, { failureReason: "download" }, { failureReason: null }]);
    await noteAutoClipFailure();
    await noteAutoClipFailure();
    expect(titles()).toEqual(["3 AutoClip runs failed in the last hour"]);
  });

  // SEC-T4: a flood of AI-output reports.
  it("flags a flood of reports once an hour, and a person at their daily limit once a day", async () => {
    const counts = (all: number, theirs: number) => reportCount.mockImplementation(async (a) => (a.where.userId ? theirs : all));
    counts(REPORT_FLOOD_THRESHOLD - 1, 3);
    await noteContentReport("u1", 20);
    expect(sendAdminStaffAlertEmail).not.toHaveBeenCalled();

    counts(REPORT_FLOOD_THRESHOLD, 3);
    await noteContentReport("u1", 20);
    await noteContentReport("u2", 20);
    expect(titles()).toEqual([`${REPORT_FLOOD_THRESHOLD} AI results reported in the last hour`]);

    vi.clearAllMocks();
    counts(1, 20);
    await noteContentReport("u1", 20);
    await noteContentReport("u1", 20);
    expect(titles()).toEqual(["payer@x.co reached the daily report limit"]);
  });

  it("never throws when the count fails", async () => {
    reportCount.mockRejectedValueOnce(new Error("db down"));
    await expect(noteContentReport("u1", 20)).resolves.toBeUndefined();
  });
});

// 2026-12-08: a rejected AWS key failed every upload for ~16.5 hours unnoticed.
describe("storage credential alert", () => {
  const keyError = Object.assign(new Error("The AWS Access Key Id you provided does not exist"), { name: "InvalidAccessKeyId" });
  it("pages staff once per hour on a credentials failure", async () => {
    await alertStorageAuthFailure(keyError);
    await alertStorageAuthFailure(keyError);
    expect(titles()).toEqual(["Uploads are failing: S3 rejected our credentials"]);
  });
  it("ignores an ordinary upload error", async () => {
    await alertStorageAuthFailure(new Error("socket hang up"));
    expect(sendAdminStaffAlertEmail).not.toHaveBeenCalled();
    expect(isStorageAuthError({ name: "SignatureDoesNotMatch" })).toBe(true);
  });
});
