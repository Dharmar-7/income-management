// next/jest pre-configures Jest for Next.js:
// — transpiles TypeScript via SWC (fast, no Babel needed)
// — resolves @/* path aliases from tsconfig.json automatically
// — mocks CSS and image imports so they don't throw errors in tests
// Run every test on Indian time, the app's users' clock, so date tests
// ("today", due days, calendar days) pass the same on CI (UTC) and locally.
process.env.TZ = 'Asia/Kolkata';

const nextJest = require('next/jest');
const createJestConfig = nextJest({ dir: './' });

module.exports = createJestConfig({
  testEnvironment: 'jsdom',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
});
