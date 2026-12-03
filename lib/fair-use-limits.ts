// Daily fair-use allowances for the free text tools. Kept apart from
// lib/fair-use.ts (which pulls in the Redis rate limiter) so client UI can
// show the same numbers the server enforces.
export const FAIR_USE_PER_DAY: Record<"free" | "paid", number> = { free: 5, paid: 50 };
