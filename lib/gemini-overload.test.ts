import { describe, expect, it, vi } from "vitest";
import { generateWithOverloadFallback, isGeminiModelRetired, isGeminiOverloaded, withRetiredModelFallback } from "./gemini-overload";

// The exact shape production threw (Sentry CLIPIRO-WEB-E).
const overloaded = () =>
  Object.assign(
    new Error(
      "[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent: [503 Service Unavailable] This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
    ),
    { status: 503 },
  );

// What a key created after the retirement gets back (2026-12-03, local key).
const retired = () =>
  Object.assign(
    new Error(
      "[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent: [404 Not Found] This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite.",
    ),
    { status: 404 },
  );

const base = { primary: "flash", fallback: "lite", timeoutMs: 1_000, primaryBackoffMs: [0, 0, 0], fallbackBackoffMs: [0, 0] };

describe("isGeminiOverloaded", () => {
  it("recognises 503/429 by status or by message", () => {
    expect(isGeminiOverloaded(overloaded())).toBe(true);
    expect(isGeminiOverloaded(new Error("[429 Too Many Requests] Resource has been exhausted"))).toBe(true);
    expect(isGeminiOverloaded(new Error("[400 Bad Request] API key not valid"))).toBe(false);
    expect(isGeminiOverloaded(new Error("Request aborted when fetching …"))).toBe(false);
  });
});

describe("generateWithOverloadFallback", () => {
  it("rides out a short spike on the primary model", async () => {
    let n = 0;
    const call = vi.fn(async (model: string) => {
      if (++n < 3) throw overloaded();
      return `ok:${model}`;
    });
    await expect(generateWithOverloadFallback({ ...base, call })).resolves.toBe("ok:flash");
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("moves to the fallback model when the primary stays overloaded", async () => {
    const onFallback = vi.fn();
    const call = vi.fn(async (model: string) => {
      if (model === "flash") throw overloaded();
      return `ok:${model}`;
    });
    await expect(generateWithOverloadFallback({ ...base, call, onFallback })).resolves.toBe("ok:lite");
    expect(call.mock.calls.filter(([m]) => m === "flash")).toHaveLength(4); // whole primary budget
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it("gives up after the fallback's budget if everything is overloaded", async () => {
    const call = vi.fn(async () => { throw overloaded(); });
    await expect(generateWithOverloadFallback({ ...base, call })).rejects.toThrow(/high demand/);
    expect(call).toHaveBeenCalledTimes(4 + 3);
  });

  it("keeps the single retry for other errors and never falls back on them", async () => {
    const call = vi.fn(async () => { throw new Error("[400 Bad Request] API key not valid"); });
    await expect(generateWithOverloadFallback({ ...base, call })).rejects.toThrow(/400/);
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls.every(([m]) => m === "flash")).toBe(true);
  });

  it("moves a timed-out pick straight to the fallback, reporting the timeout (CLIPIRO-WEB-B)", async () => {
    // A primary that never answers: our timeout aborts it, and the SDK rejects
    // with its own vague "Request aborted" error.
    const call = vi.fn((model: string, signal: AbortSignal) =>
      model === "flash"
        ? new Promise<string>((_, reject) => signal.addEventListener("abort", () => reject(new Error("[GoogleGenerativeAI Error]: Request aborted when fetching …: This operation was aborted"))))
        : Promise.resolve(`ok:${model}`),
    );
    const onFallback = vi.fn();
    await expect(generateWithOverloadFallback({ ...base, timeoutMs: 20, call, onFallback })).resolves.toBe("ok:lite");
    expect(call.mock.calls.filter(([m]) => m === "flash")).toHaveLength(1); // not retried on the same model
    expect(String(onFallback.mock.calls[0][0])).toMatch(/Timed out after 20ms/);
  });

  it("reports the timeout itself when the fallback times out too", async () => {
    const call = vi.fn((_m: string, signal: AbortSignal) =>
      new Promise<string>((_, reject) => signal.addEventListener("abort", () => reject(new Error("This operation was aborted")))));
    await expect(generateWithOverloadFallback({ ...base, timeoutMs: 20, call })).rejects.toThrow(/Timed out after 20ms/);
    expect(call).toHaveBeenCalledTimes(2); // one on each model
  });
});

describe("isGeminiModelRetired", () => {
  it("recognises the retirement 404 and the not-found wording, not other errors", () => {
    expect(isGeminiModelRetired(retired())).toBe(true);
    expect(isGeminiModelRetired(new Error("[404 Not Found] models/gemini-9-flash is not found for API version v1beta, or is not supported for generateContent."))).toBe(true);
    expect(isGeminiModelRetired(Object.assign(new Error("Error fetching from …/models/x:generateContent: [404 Not Found]"), { status: 404 }))).toBe(true);
    expect(isGeminiModelRetired(overloaded())).toBe(false);
    expect(isGeminiModelRetired(new Error("[400 Bad Request] API key not valid"))).toBe(false);
    expect(isGeminiModelRetired(new Error("[404 Not Found] file not found"))).toBe(false);
  });
});

describe("generateWithOverloadFallback with a retired primary", () => {
  it("moves to the fallback at once, without retrying the primary", async () => {
    const onFallback = vi.fn();
    const call = vi.fn(async (model: string) => {
      if (model === "flash") throw retired();
      return `ok:${model}`;
    });
    await expect(generateWithOverloadFallback({ ...base, call, onFallback })).resolves.toBe("ok:lite");
    expect(call.mock.calls.filter(([m]) => m === "flash")).toHaveLength(1);
    expect(String(onFallback.mock.calls[0][0])).toMatch(/no longer available/);
  });

  it("does not retry a retired fallback either", async () => {
    const call = vi.fn(async () => { throw retired(); });
    await expect(generateWithOverloadFallback({ ...base, call })).rejects.toThrow(/no longer available/);
    expect(call).toHaveBeenCalledTimes(2); // one on each model
  });
});

describe("withRetiredModelFallback", () => {
  const retry = { timeoutMs: 1_000, baseDelayMs: 0 };

  it("defaults to the shared text models", async () => {
    const call = vi.fn(async (model: string) => `ok:${model}`);
    await expect(withRetiredModelFallback({ call, retry })).resolves.toBe("ok:gemini-2.5-flash");
  });

  it("re-runs a retired primary once on the fallback model", async () => {
    const onFallback = vi.fn();
    const call = vi.fn(async (model: string) => {
      if (model === "gemini-2.5-flash") throw retired();
      return `ok:${model}`;
    });
    await expect(withRetiredModelFallback({ call, retry, onFallback })).resolves.toBe("ok:gemini-3.5-flash-lite");
    expect(call).toHaveBeenCalledTimes(2);
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it("keeps the plain retry behaviour for other errors and never falls back on them", async () => {
    const call = vi.fn(async () => { throw overloaded(); });
    await expect(withRetiredModelFallback({ call, retry: { ...retry, maxAttempts: 3 } })).rejects.toThrow(/high demand/);
    expect(call).toHaveBeenCalledTimes(3);
    expect(call.mock.calls.every(([m]) => m === "gemini-2.5-flash")).toBe(true);
  });

  it("honours the caller's own isRetryable", async () => {
    const call = vi.fn(async () => { throw new Error("nope"); });
    await expect(withRetiredModelFallback({ call, retry: { ...retry, isRetryable: () => false } })).rejects.toThrow("nope");
    expect(call).toHaveBeenCalledTimes(1);
  });
});
