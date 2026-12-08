import { permanentRedirect } from "next/navigation";

// Short link for ads, emails and socials (clipiro.com/autopilot). The page
// itself lives with the other product pages at /tools/autopilot.
export default function AutopilotShortLink() {
  permanentRedirect("/tools/autopilot");
}
