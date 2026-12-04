import { defineConfig } from 'vitest/config'

// Database rules tests against the Realtime Database emulator. Run through `npm run test:rules`, which starts the
// emulator (firebase emulators:exec, demo project, needs Java 11+) and sets FIREBASE_DATABASE_EMULATOR_HOST.
export default defineConfig({
  test: {
    include: ['rules/**/*.emulator.test.ts'],
    environment: 'node',
    testTimeout: 20000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
})
