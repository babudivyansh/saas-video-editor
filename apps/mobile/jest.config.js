/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  // Screen tests render whole routes; on a cold transform cache (every CI run)
  // the heaviest ones can pass the 5 s default.
  testTimeout: 60000,
  // Reanimated 4.7 / Worklets 0.13 load their JS (web) implementations under Jest
  // through this resolver; without it, Gesture Handler 3's detector finds no Reanimated.
  resolver: "react-native-reanimated/jest/resolver",
  setupFiles: ["<rootDir>/jest.setup.js"],
  setupFilesAfterEnv: ["<rootDir>/src/test/afterEnv.ts"],
  testPathIgnorePatterns: ["/node_modules/", "/dist-check/"],
  // jest-expo's list plus @shopify/flash-list, which ships ES modules only since 2.3 (SDK 58).
  transformIgnorePatterns: [
    "/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@shopify/flash-list))",
    "/node_modules/react-native-reanimated/plugin/",
    "/node_modules/@react-native/babel-preset/",
  ],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@mocks/(.*)$": "<rootDir>/mocks/$1",
    // packages/shared's imports resolve to this app's copy (see metro.config.js).
    "^zod$": require.resolve("zod", { paths: [__dirname] }),
    // Babel's output for packages/shared (e.g. the API client's classes)
    // requires its runtime helpers, which only this app has installed.
    "^@babel/runtime/(.*)$": `${require("path").dirname(require.resolve("@babel/runtime/package.json", { paths: [__dirname] }))}/$1`,
  },
};
