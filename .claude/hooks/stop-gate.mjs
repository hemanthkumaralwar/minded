// Stop: if there are uncommitted code changes, run the gate. A failing gate blocks
// the agent from finishing its turn and feeds back the real output.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { readInput, root } from './protected.mjs';

const input = readInput();
if (input.stop_hook_active) process.exit(0); // already continued once; let it stop and report
if (!existsSync(path.join(root, 'scripts/gate.sh'))) process.exit(0);

const st = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
if (st.status !== 0) process.exit(0);
const codeChanges = st.stdout
  .split(/\r?\n/)
  .filter(Boolean)
  .map((l) => l.slice(3).replace(/^"|"$/g, ''))
  .filter((p) => !/\.md$/i.test(p) && !p.startsWith('.gate/'));
if (codeChanges.length === 0) process.exit(0);

const gate = spawnSync('bash', ['scripts/gate.sh'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
if (gate.status === 0) process.exit(0);

let summary = gate.stdout || '';
try {
  const log = readFileSync(path.join(root, '.gate/last.log'), 'utf8').split(/\r?\n/);
  summary = [
    ...log.filter((l) => /^(PASS|FAIL|SKIP|GATE:)/.test(l)),
    '--- last 40 lines of .gate/last.log ---',
    ...log.slice(-40),
  ].join('\n');
} catch {}

process.stderr.write(
  `The gate fails on your uncommitted changes. A step is not done until scripts/gate.sh passes.\n` +
    `Fix the cause, never the tests, the gate or the scope. If this is your 3rd failed attempt ` +
    `on the same problem, stop and report it instead.\n\n${summary}\n`,
);
process.exit(2);
