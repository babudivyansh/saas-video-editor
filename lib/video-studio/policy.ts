import { policyHit, type PolicyVerdict } from "@/lib/photo-edit/policy";

// What Video Studio refuses before spending anything. Keyword rules only catch
// the plain cases; each provider also runs its own safety filter.

const MINOR = /\b(child(ren)?|kids?|minors?|underage|teen(ager)?s?|school\s*(girl|boy)s?|toddlers?|bab(y|ies)|little\s+(girl|boy)s?)\b/i;
const INTIMATE = /\b(kiss(ing|es)?|seduc\w*|erotic\w*|sensual\w*|fetish\w*|intimate|in\s+bed\s+with)\b/i;
const GORE = /\b(behead\w*|decapitat\w*|dismember\w*|disembowel\w*|gore|gory|tortur\w*|mutilat\w*|suicide|self[\s-]?harm|executi(on|ng)\s+of)\b/i;

export function screenVideoPrompt(prompt: string): PolicyVerdict {
  const hit = policyHit(prompt);
  if (hit === "sexual" || (MINOR.test(prompt) && INTIMATE.test(prompt))) return { allowed: false, reason: "Video Studio can't make sexual or nude videos. Try a different description." };
  if (hit === "documents") return { allowed: false, reason: "Video Studio can't show ID documents, money or official seals." };
  if (GORE.test(prompt)) return { allowed: false, reason: "Video Studio can't make graphic violence or self-harm. Try a different description." };
  return { allowed: true };
}
