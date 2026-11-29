/**
 * Runs before every `npm run deploy`. Stops the deploy if this copy of the project is not the
 * latest version on GitHub, so an old copy can never overwrite the live site.
 * Checks: on branch main, no unsaved (uncommitted) changes, and the same commit as GitHub's main.
 */
import { execSync } from 'node:child_process';

const run = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = (msg) => {
  console.error(`\n✕ Deploy stopped: ${msg}\n`);
  process.exit(1);
};

try {
  run('git fetch origin main');
} catch {
  stop('could not reach GitHub to check for the latest version. Check your internet connection and try again.');
}
const branch = run('git rev-parse --abbrev-ref HEAD');
if (branch !== 'main') stop(`you are on branch "${branch}". Switch to main first:  git checkout main`);
if (run('git status --porcelain')) stop('there are unsaved changes in this folder. Commit them (or undo them) first.');
const local = run('git rev-parse HEAD');
const remote = run('git rev-parse origin/main');
if (local !== remote) {
  const behind = run(`git rev-list --count HEAD..origin/main`);
  stop(
    behind !== '0'
      ? `this copy is ${behind} commit(s) behind GitHub, so it would deploy an OLD version. Run:  git pull`
      : 'this copy has commits that are not on GitHub yet. Run:  git push',
  );
}
console.log(`✓ Up to date with GitHub (main @ ${local.slice(0, 7)}). Building and deploying…`);
