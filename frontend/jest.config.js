/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'jsdom',
  transform: {
    // Owner-approved Option A (2026-11-30): the committed tsconfig sets
    // "jsx": "preserve", so bare ts-jest emits raw JSX and every tsx suite
    // fails to run. This single transform-option override (jsx react-jsx)
    // plus the CSS moduleNameMapper entry below are the complete permitted
    // jest config changes for US-6 — no other config changes.
    '^.+\\.(ts|tsx)$': ['ts-jest', { tsconfig: { jsx: 'react-jsx' } }],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^.+\\.css$': '<rootDir>/jest.style-mock.js',
  },
  setupFilesAfterEnv: ['<rootDir>/src/setupTests.ts'],
  testPathIgnorePatterns: ['<rootDir>/tests/e2e/'],
};
