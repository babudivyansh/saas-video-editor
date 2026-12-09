import { z } from "zod";
import { validateCaptionStyle, type CaptionStyleOverride } from "../captions/style";

// Saved caption looks (CAP-005): a library template plus a style override,
// the same rows as the web's Caption Studio "My templates" (UserCaptionTemplate,
// lib/captions/user-templates.ts), so a look made on either shows on both.

export const captionStyleOverrideSchema = z.custom<CaptionStyleOverride>((v) => validateCaptionStyle(v) === null, { message: "That caption style isn't valid." });

export const captionLookSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseTemplateId: z.string(),
  style: captionStyleOverrideSchema,
  isDefault: z.boolean(),
  updatedAt: z.string(),
});
export type CaptionLook = z.infer<typeof captionLookSchema>;

export const captionLooksResponse = z.object({
  looks: z.array(captionLookSchema),
  /** How many the plan keeps. */
  limit: z.number().int().nonnegative(),
});

export const captionLookCreateRequest = z.object({
  name: z.string().trim().min(1, "Name the look").max(60),
  baseTemplateId: z.string().min(1),
  style: captionStyleOverrideSchema.default({}),
  isDefault: z.boolean().default(false),
});
export type CaptionLookCreate = z.input<typeof captionLookCreateRequest>;
export const captionLookUpdateRequest = captionLookCreateRequest.partial();
export const captionLookResponse = z.object({ look: captionLookSchema });
