import { describe, expect, it } from 'vitest';
import { plan } from './e2e-plan.mjs';

const CONF = 'tests/e2e/wdio.conf.ts';
const MODE = './tests/e2e/specs/mode.e2e.ts';

describe('npm run e2e argument handling', () => {
  it('with no arguments: builds, runs everything but mode.e2e, then mode.e2e alone', () => {
    expect(plan([])).toEqual({
      build: true,
      runs: [
        ['run', CONF, '--exclude', MODE],
        ['run', CONF, '--spec', MODE],
      ],
    });
  });

  it('with --spec: builds, then runs only what was asked, once', () => {
    expect(plan(['--spec', 'tests/e2e/specs/files.e2e.ts'])).toEqual({
      build: true,
      runs: [['run', CONF, '--spec', 'tests/e2e/specs/files.e2e.ts']],
    });
    expect(plan(['--spec=a.e2e.ts', '--spec', 'b.e2e.ts'])).toEqual({
      build: true,
      runs: [['run', CONF, '--spec=a.e2e.ts', '--spec', 'b.e2e.ts']],
    });
  });

  it('--no-build skips the build and is not passed to wdio', () => {
    expect(plan(['--no-build', '--spec', MODE])).toEqual({ build: false, runs: [['run', CONF, '--spec', MODE]] });
    expect(plan(['--no-build']).build).toBe(false);
    expect(plan(['--no-build']).runs).toHaveLength(2);
  });

  it('other wdio options without --spec keep the default split and reach both runs', () => {
    expect(plan(['--logLevel', 'info'])).toEqual({
      build: true,
      runs: [
        ['run', CONF, '--exclude', MODE, '--logLevel', 'info'],
        ['run', CONF, '--spec', MODE, '--logLevel', 'info'],
      ],
    });
  });
});
