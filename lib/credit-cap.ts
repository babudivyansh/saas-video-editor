import { AsyncLocalStorage } from "node:async_hooks";

// The most a piece of work may charge (web assistant PRD, decision D1: never
// spend more than the person was shown). Clipiro AI runs a tool's own web
// route inside `withCreditCap`, with the price from its card; chargeCredits
// then refuses any charge that would go past it, before taking anything. So
// if the route works the price out differently from the card (a file whose
// length reads a little longer, a price changed by an admin a moment ago),
// nothing is charged and the person is asked again.
//
// Outside `withCreditCap` there is no cap and nothing changes.

interface Cap {
  left: number;
  /** Clip Minutes it may spend; undefined = not capped. */
  minutesLeft?: number;
  refused: boolean;
}

const caps = new AsyncLocalStorage<Cap>();

/**
 * Runs `work` with at most `max` credits (and, if given, `maxMinutes` Clip
 * Minutes) to spend. `refused` says whether a charge was turned away for being over it.
 */
export async function withCreditCap<T>(max: number, work: () => Promise<T>, maxMinutes?: number): Promise<{ value: T; refused: boolean }> {
  const cap: Cap = { left: Math.max(0, Math.floor(max)), ...(maxMinutes === undefined ? {} : { minutesLeft: Math.max(0, Math.floor(maxMinutes)) }), refused: false };
  const value = await caps.run(cap, work);
  return { value, refused: cap.refused };
}

/** Takes `amount` from the current cap. False, and nothing taken, when it would go over. Always true outside a cap. */
export function takeFromCap(amount: number): boolean {
  const cap = caps.getStore();
  if (!cap) return true;
  if (amount > cap.left) {
    cap.refused = true;
    return false;
  }
  cap.left -= amount;
  return true;
}

/** The same for Clip Minutes (lib/minutes.ts spendMinutes). Always true outside a cap, or when minutes aren't capped. */
export function takeMinutesFromCap(amount: number): boolean {
  const cap = caps.getStore();
  if (cap?.minutesLeft === undefined) return true;
  if (amount > cap.minutesLeft) {
    cap.refused = true;
    return false;
  }
  cap.minutesLeft -= amount;
  return true;
}
