#!/usr/bin/env node
/* The commit the page is built from, for its footer, or a refusal.

   node app/commit.mjs          prints the short commit of HEAD, or exits 1 naming why it will not
   node app/commit.mjs --dev    prints it anyway, warning on stderr; for the dev bundle and anvil builds, which never ship

   What the hash pins: the UI source and the build tooling at that commit. What it does not: the
   document's bytes, which also follow the substituted addresses and the deploy logs, and those are
   deliberately not in the tree. So the same commit built against two deployments gives two documents.

   It refuses on exactly two things, because either one makes the hash name a tree that is not what
   was built:
     - a tracked modification, staged or not (`git diff --quiet HEAD --`);
     - an untracked file under app/, because the build inlines files from that directory.
   Untracked files anywhere else are allowed on purpose: on a public chain the build runs after the
   deploy, with broadcast/<script>/<chain>/run-latest.json and deployments/<chain>.json present and
   untracked by design (.gitignore ignores only the dev chains' logs, and committing a public chain's
   record arms the attest and addresses workflows). A whole-tree check such as `git status
   --porcelain` would refuse exactly the build a deploy exists to make. Do not tighten this to that. */
import { execFileSync } from 'node:child_process';

const dev = process.argv.includes('--dev');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = why => { process.stderr.write(`commit: ${why}\n`); process.exit(1); };

let top;
try { top = git('rev-parse', '--show-toplevel'); } catch { stop('not inside a git checkout, so there is no commit to name'); }

const reasons = [];
const modified = git('-C', top, 'diff', '--name-only', 'HEAD', '--');
if (modified) reasons.push(`tracked files differ from HEAD: ${modified.split('\n').join(', ')}`);
const untracked = git('-C', top, 'ls-files', '--others', '--exclude-standard', '--', 'app/');
if (untracked) reasons.push(`untracked files under app/: ${untracked.split('\n').join(', ')}`);

const head = git('-C', top, 'rev-parse', '--short', 'HEAD');
if (reasons.length) {
  const msg = `HEAD is ${head}, but this tree is not what HEAD names, so the footer would lie — ${reasons.join('; ')}`;
  if (!dev) stop(`${msg}. Commit or stash first.`);
  process.stderr.write(`commit: (dev build or dev chain, so printing it anyway) ${msg}\n`);
}
process.stdout.write(head + '\n');
