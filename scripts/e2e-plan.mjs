// What `npm run e2e` does with its arguments (pure, so it can be tested; scripts/e2e.mjs runs the plan).
//
//   npm run e2e                                  build, every spec except mode.e2e, then mode.e2e alone
//   npm run e2e -- --spec <file> [--spec <f2>]   build, then only those specs
//   npm run e2e -- --no-build ...                the same without the build (the debug exe must be current)
//
// mode.e2e times the Markdown | Preview switch, so by default it runs in a wdio run of its own, with nothing else
// competing for the machine.

const CONF = 'tests/e2e/wdio.conf.ts';
const MODE = './tests/e2e/specs/mode.e2e.ts';

/**
 * @param {string[]} args the arguments after `--`
 * @returns {{ build: boolean, runs: string[][] }} whether to build, and the argument list of each wdio run in turn
 */
export function plan(args) {
  const build = !args.includes('--no-build');
  const rest = args.filter((a) => a !== '--no-build');
  const named = rest.some((a) => a === '--spec' || a.startsWith('--spec='));
  if (named) return { build, runs: [['run', CONF, ...rest]] };
  return {
    build,
    runs: [
      ['run', CONF, '--exclude', MODE, ...rest],
      ['run', CONF, '--spec', MODE, ...rest],
    ],
  };
}
