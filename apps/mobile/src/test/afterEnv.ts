import { resetAssistantMocks } from "@mocks/home";
import { resetToolJobs } from "@mocks/jobs";
import { pollMs } from "@/lib/poll";
import { motion } from "@/motion/config";
import { installMockServer } from "./mockServer";

// Numbers are right at once and nothing loops; src/motion/__tests__ turns it on.
motion.enabled = false;

// Reanimated's Jest setup (its testing guide): animation timers and matchers.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("react-native-reanimated").setUpTests();

// Every test starts with the mock fixtures behind the API client (see
// mockServer.ts). A test that installs its own fake replaces it, and its
// restore() puts this one back.
let restore: () => void = () => {};
beforeEach(() => {
  // Jobs finish after a poll or two; no test should wait seconds for them.
  pollMs.tool = 5;
  pollMs.export = 5;
  resetToolJobs();
  resetAssistantMocks();
  restore = installMockServer();
});
afterEach(() => restore());
