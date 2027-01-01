/** Who can open Video Studio, from nobody to everyone. */
export const ROLLOUT_STAGES = ["off", "admins", "pro", "all"] as const;
export type RolloutStage = (typeof ROLLOUT_STAGES)[number];
