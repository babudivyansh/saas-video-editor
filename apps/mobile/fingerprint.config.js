// Fingerprint settings for the `fingerprint` runtime-version policy (app.json).
//
// google-services.json reaches EAS builds as the GOOGLE_SERVICES_JSON secret
// file, which EAS writes OUTSIDE the project (workingdir/eas-environment-secrets,
// i.e. ../../../ from apps/mobile in this monorepo). It doesn't exist on a
// developer's machine, so the local fingerprint lacked it while EAS's had it,
// and EAS failed the build with "Runtime version mismatch" (2026-12-06, build
// 890985b5). Ignoring that folder keeps both fingerprints equal. Changing the
// Firebase file then doesn't bump the runtime version on its own: ship a new
// build when you change it.
/** @type {import('expo/fingerprint').Config} */
const config = {
  ignorePaths: ["../../../eas-environment-secrets/**"],
};

module.exports = config;
