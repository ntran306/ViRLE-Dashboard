import { defineConfig } from 'vitest/config'

// Local-time helpers (days, ISO weeks) are tested against UTC so results don't depend on the machine's zone.
process.env.TZ = 'UTC'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'rules/**/*.test.ts'],
    exclude: ['rules/**/*.emulator.test.ts', '**/node_modules/**'],
    environment: 'node',
  },
})
