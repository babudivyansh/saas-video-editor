import { z } from "zod";

// Brainstormer (TOOL-T3): five short-video ideas for a topic, from the web's
// tool (Gemini). Free within a daily fair-use cap; the server says when it's used up.

export const BRAINSTORM_TONES = ["Funny", "Educational", "Inspiring", "Bold", "Calm"] as const;
export const BRAINSTORM_TYPES = ["Talking head", "Tutorial", "Vlog", "Story", "List"] as const;

export const brainstormRequest = z.object({
  topic: z.string().trim().min(1, "Type a topic").max(200),
  tone: z.string().trim().max(100).optional(),
  targetAudience: z.string().trim().max(200).optional(),
  videoType: z.string().trim().max(100).optional(),
});
export type BrainstormRequest = z.input<typeof brainstormRequest>;

export const brainstormResponse = z.object({ ideas: z.array(z.object({ title: z.string(), description: z.string() })) });
export type BrainstormIdea = z.infer<typeof brainstormResponse>["ideas"][number];
