// Video Studio's public launch switch: its page at /tools/ai-video-generator,
// the navbar, footer, sitemap, pricing table, help article, and the Home and
// AI Tools entries for everyone.
//
// Flip this to true only after the admin stage (/admin/models) is "Everyone"
// and has been steady for a week: a public page for a tool people can't open
// is worse than none. Until then, anyone the stage allows still finds the tool
// in the AI Tools hub (app/hooks/useVideoStudioAccess.ts). Client-safe.
export const VIDEO_STUDIO_LIVE = false;
