import { describe, expect, it } from "vitest";
import { takeFromCap, withCreditCap } from "./credit-cap";

describe("the price cap", () => {
  it("lets charges through up to the cap, refuses the one past it, and says so", async () => {
    const { value, refused } = await withCreditCap(5, async () => [takeFromCap(3), takeFromCap(3), takeFromCap(2), takeFromCap(0)]);
    expect(value).toEqual([true, false, true, true]);
    expect(refused).toBe(true);
  });

  it("follows the work through awaits, and nothing outside it is capped", async () => {
    const tick = () => new Promise((r) => setTimeout(r, 1));
    const { value, refused } = await withCreditCap(1, async () => {
      await tick();
      return takeFromCap(2);
    });
    expect([value, refused]).toEqual([false, true]);
    expect(takeFromCap(1_000_000)).toBe(true);
  });

  it("keeps two pieces of work apart", async () => {
    const [a, b] = await Promise.all([withCreditCap(2, async () => takeFromCap(2)), withCreditCap(0, async () => takeFromCap(1))]);
    expect([a.value, b.value]).toEqual([true, false]);
  });
});
