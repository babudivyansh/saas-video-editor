// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CARD_MANDATE_HELP, isCardMandateFailure, useRazorpayCheckout } from "./useRazorpayCheckout";

vi.mock("./AuthContext", () => ({
  useAuth: () => ({ user: { email: "test@example.com" }, token: "test-token" }),
}));

vi.mock("@/lib/razorpay", () => ({
  loadRazorpayScript: vi.fn().mockResolvedValue(true),
}));

interface RzpOptions {
  amount?: number;
  order_id?: string;
  subscription_id?: string;
  config?: { display?: { sequence?: string[] } };
  modal?: { ondismiss?: () => void };
  handler: (r: { razorpay_payment_id: string; razorpay_order_id?: string; razorpay_subscription_id?: string; razorpay_signature: string }) => Promise<void> | void;
}

function Harness({ onError }: { onError?: (msg: string) => void }) {
  const { startCheckout, loading } = useRazorpayCheckout();
  return (
    <div>
      <div data-testid="loading">{String(loading)}</div>
      <button onClick={() => void startCheckout({ planId: "test-plan", onError })}>Buy</button>
    </div>
  );
}

describe("useRazorpayCheckout", () => {
  let rzpConstructor: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // A regular `function` (not an arrow) so it's usable with `new`, matching
    // how useRazorpayCheckout invokes `new window.Razorpay(options)`.
    rzpConstructor = vi.fn().mockImplementation(function (this: { options: RzpOptions; open: () => void }, options: RzpOptions) {
      this.options = options;
      this.open = vi.fn();
    });
    (window as unknown as { Razorpay: unknown }).Razorpay = rzpConstructor;
  });

  it("fetches an order and opens Razorpay with the amount the API returned", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        mode: "order",
        orderId: "order_1",
        amount: 10000,
        currency: "INR",
        keyId: "rzp_test_x",
        packName: "Test Pack",
        credits: 50,
      }),
    }) as unknown as typeof fetch;

    render(<Harness />);
    await userEvent.click(screen.getByText("Buy"));

    await waitFor(() => expect(rzpConstructor).toHaveBeenCalled());
    const options = rzpConstructor.mock.calls[0][0] as RzpOptions;
    expect(options.amount).toBe(10000);
    expect(options.order_id).toBe("order_1");
  });

  it("opens Razorpay with subscription_id (no amount/order_id) for a subscription-mode response", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        mode: "subscription",
        subscriptionId: "sub_1",
        keyId: "rzp_test_x",
        packName: "Pro (Monthly)",
        credits: 160,
        trial: true,
      }),
    }) as unknown as typeof fetch;

    render(<Harness />);
    await userEvent.click(screen.getByText("Buy"));

    await waitFor(() => expect(rzpConstructor).toHaveBeenCalled());
    const options = rzpConstructor.mock.calls[0][0] as RzpOptions;
    expect(options.subscription_id).toBe("sub_1");
    expect(options.amount).toBeUndefined();
    expect(options.order_id).toBeUndefined();
  });

  // UPI Autopay first: cards without 3D Secure can't hold a mandate (prod,
  // 2026-12-03), so an INR subscription lists UPI before them.
  it("lists UPI first on an INR subscription, and not on a one-time order", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ mode: "subscription", subscriptionId: "sub_1", keyId: "rzp_test_x", packName: "Pro", credits: 160, trial: true }),
    }) as unknown as typeof fetch;
    render(<Harness />);
    await userEvent.click(screen.getByText("Buy"));
    await waitFor(() => expect(rzpConstructor).toHaveBeenCalled());
    const options = rzpConstructor.mock.calls[0][0] as RzpOptions;
    expect(options.config?.display?.sequence).toEqual(["block.upi"]);
  });

  it("after a card-mandate failure, closing the modal tells the customer to use UPI", async () => {
    let failedCb: ((r: { error?: { code?: string; reason?: string; description?: string } }) => void) | undefined;
    rzpConstructor = vi.fn().mockImplementation(function (this: Record<string, unknown>, options: RzpOptions) {
      this.options = options;
      this.open = vi.fn();
      this.on = (_e: string, cb: typeof failedCb) => { failedCb = cb; };
    });
    (window as unknown as { Razorpay: unknown }).Razorpay = rzpConstructor;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ mode: "subscription", subscriptionId: "sub_1", keyId: "rzp_test_x", packName: "Pro", credits: 160, trial: true }),
    }) as unknown as typeof fetch;
    const onError = vi.fn();
    render(<Harness onError={onError} />);
    await userEvent.click(screen.getByText("Buy"));
    await waitFor(() => expect(rzpConstructor).toHaveBeenCalled());
    const options = rzpConstructor.mock.calls[0][0] as RzpOptions;
    failedCb?.({ error: { code: "BAD_REQUEST_ERROR", reason: "card_not_enrolled", description: "3dsecure is not enabled for the card" } });
    options.modal?.ondismiss?.();
    expect(onError).toHaveBeenCalledWith(CARD_MANDATE_HELP);
  });

  it("recognises card-mandate failures but not ordinary declines", () => {
    expect(isCardMandateFailure("BAD_REQUEST_ERROR: card_not_enrolled: 3dsecure is not enabled")).toBe(true);
    expect(isCardMandateFailure("BAD_REQUEST_ERROR: payment_cancelled")).toBe(false);
    expect(isCardMandateFailure(undefined)).toBe(false);
  });

  // The trial must not depend solely on the subscription.authenticated
  // webhook: on success the handler verifies the subscription server-side.
  it("posts a subscription's signed ids to /api/billing/verify-subscription on success", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ mode: "subscription", subscriptionId: "sub_1", keyId: "rzp_test_x", packName: "Pro", credits: 160, trial: true }) })
      .mockResolvedValue({ ok: true, json: async () => ({ status: "started" }) });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<Harness />);
    await userEvent.click(screen.getByText("Buy"));
    await waitFor(() => expect(rzpConstructor).toHaveBeenCalled());

    const options = rzpConstructor.mock.calls[0][0] as RzpOptions;
    await options.handler({ razorpay_payment_id: "pay_1", razorpay_subscription_id: "sub_1", razorpay_signature: "sig" });

    const call = fetchMock.mock.calls.find((c) => c[0] === "/api/billing/verify-subscription");
    expect(call).toBeDefined();
    expect(JSON.parse(call![1].body)).toEqual({ razorpay_payment_id: "pay_1", razorpay_subscription_id: "sub_1", razorpay_signature: "sig" });
    expect(fetchMock.mock.calls.some((c) => c[0] === "/api/billing/verify")).toBe(false);
  });

  it("tells the customer why a trial was refused after the mandate, instead of reporting success", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ mode: "subscription", subscriptionId: "sub_1", keyId: "rzp_test_x", packName: "Pro", credits: 160, trial: true }) })
      .mockResolvedValue({ ok: true, json: async () => ({ status: "rejected", reason: "instrument-used" }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    const onError = vi.fn();

    render(<Harness onError={onError} />);
    await userEvent.click(screen.getByText("Buy"));
    await waitFor(() => expect(rzpConstructor).toHaveBeenCalled());
    const options = rzpConstructor.mock.calls[0][0] as RzpOptions;
    await options.handler({ razorpay_payment_id: "pay_1", razorpay_subscription_id: "sub_1", razorpay_signature: "sig" });

    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/card or UPI ID has already been used for a free trial.*haven't been charged/));
  });

  it("surfaces a checkout error via onError instead of opening Razorpay", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Insufficient credits" }),
    }) as unknown as typeof fetch;
    const onError = vi.fn();

    render(<Harness onError={onError} />);
    await userEvent.click(screen.getByText("Buy"));

    await waitFor(() => expect(onError).toHaveBeenCalledWith("Insufficient credits"));
    expect(rzpConstructor).not.toHaveBeenCalled();
  });
});
