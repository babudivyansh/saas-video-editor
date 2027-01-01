import type { VideoAspect } from "@/lib/models/videoModels";

// Camera moves and starter ideas for Video Studio. Each move is plain words
// added to the prompt, so it works on every model and the user can edit it.

export const CAMERA_MOVES = [
  { id: "push-in", label: "Slow push in", text: "Slow push-in camera move." },
  { id: "pull-out", label: "Pull out", text: "The camera slowly pulls out to reveal the scene." },
  { id: "orbit", label: "Orbit", text: "The camera orbits smoothly around the subject." },
  { id: "crane-up", label: "Crane up", text: "The camera rises in a slow crane shot." },
  { id: "track", label: "Follow", text: "The camera follows the subject from the side." },
  { id: "handheld", label: "Handheld", text: "Natural handheld camera." },
  { id: "top-down", label: "Top down", text: "Shot from directly above." },
  { id: "still", label: "Still camera", text: "Locked-off camera, no camera movement." },
] as const;

/** Add a camera move to the prompt, or take it out again if it's there. */
export function toggleMove(prompt: string, text: string): string {
  if (prompt.includes(text)) return prompt.replace(text, "").replace(/ {2,}/g, " ").trim();
  return prompt.trim() ? `${prompt.trim()} ${text}` : text;
}

export interface VideoIdea { id: string; title: string; category: string; prompt: string; aspect: VideoAspect; seconds: 5 | 10 }

export const VIDEO_IDEAS: readonly VideoIdea[] = [
  { id: "chai", title: "Chai being poured", category: "Food", aspect: "9:16", seconds: 5, prompt: "Steaming masala chai poured from a height into a clay cup at a street stall, warm morning light, steam rising, close-up. Slow push-in camera move." },
  { id: "product", title: "Product on a plinth", category: "Product", aspect: "9:16", seconds: 5, prompt: "A glass perfume bottle on a stone plinth, soft studio light moving across the glass, light mist, dark green background. The camera orbits smoothly around the subject." },
  { id: "street", title: "Busy Indian street", category: "City", aspect: "9:16", seconds: 5, prompt: "A busy market street in Jaipur at golden hour, auto-rickshaws and shoppers passing colourful stalls, dust in the sunlight. The camera follows the subject from the side." },
  { id: "rain", title: "Rain on a window", category: "Mood", aspect: "9:16", seconds: 10, prompt: "Rain running down a cafe window at night, blurred city lights behind, a cup of coffee on the sill. Locked-off camera, no camera movement." },
  { id: "drone", title: "Mountain reveal", category: "Travel", aspect: "16:9", seconds: 10, prompt: "Aerial shot over a misty pine forest opening onto snowy Himalayan peaks at sunrise. The camera rises in a slow crane shot." },
  { id: "desk", title: "Creator at work", category: "Business", aspect: "9:16", seconds: 5, prompt: "A young video creator editing on a laptop at a tidy desk, soft window light, plants in the background, shallow depth of field. Slow push-in camera move." },
  { id: "toon", title: "Cartoon astronaut", category: "Animated", aspect: "9:16", seconds: 5, prompt: "A friendly 3D cartoon astronaut waving while floating past a glowing purple planet, playful, bright colours." },
  { id: "sizzle", title: "Sizzling pan", category: "Food", aspect: "1:1", seconds: 5, prompt: "Vegetables tossed in a hot pan, flames licking the edge, oil sparkling, slow motion. Shot from directly above." },
];
