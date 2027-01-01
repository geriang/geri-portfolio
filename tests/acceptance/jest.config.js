const path = require('path');

/**
 * Acceptance-suite harness (US-18 and later stories). Tests live in this
 * directory and exercise the backend through its public seams only. Module
 * resolution is rooted at backend/ so the single node_modules tree is shared;
 * the backend's own suites (backend/jest.config.js) never scan this folder.
 */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: path.join(__dirname, '..', '..', 'backend'),
  roots: [__dirname],
  testMatch: ['**/*.test.ts'],
  modulePaths: [path.join(__dirname, '..', '..', 'backend', 'node_modules')],
  globals: {
    'ts-jest': {
      isolatedModules: true,
    },
  },
};
