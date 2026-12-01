// SessionStart: re-inject workflow state so a fresh session doesn't work from a stale picture.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './protected.mjs';

const read = (f) => {
  try {
    return readFileSync(path.join(root, f), 'utf8');
  } catch {
    return null;
  }
};
const out = ['## Workflow state (auto-injected at session start)'];

const br = spawnSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' });
if (br.status === 0) out.push(`- Branch: ${br.stdout.trim() || '(detached)'}`);

// Workflow notes are local and git-ignored.
const W = '.workflow/';

const plan = read(W + 'PLAN.md');
if (plan) {
  const steps = [...plan.matchAll(/^#{2,4}\s*\[( |x|X)\]\s*(.+)$/gm)];
  const done = steps.filter((m) => m[1] !== ' ').length;
  const next = steps.find((m) => m[1] === ' ');
  out.push(`- PLAN: ${done}/${steps.length} steps done. Next: ${next ? next[2].trim() : 'none'}`);
} else out.push(`- PLAN: none yet (${W}PLAN.md)`);

const brief = read(W + 'BRIEF.md');
if (brief) {
  const ui = /UI:\s*yes/i.test(brief);
  if (ui) {
    let approved = true;
    try {
      readFileSync(path.join(root, W + 'mockup/APPROVED.md'));
    } catch {
      approved = false;
    }
    out.push(`- Mock UI: ${approved ? 'approved' : 'NOT approved (no application code yet)'}`);
  }
  const unconfirmed = brief.split(/\r?\n/).filter((l) => l.includes('|') && /\bunconfirmed\b/i.test(l));
  out.push(`- BRIEF: ${unconfirmed.length} unconfirmed assumption(s)`);
  for (const l of unconfirmed) out.push(`  ${l.trim()}`);
}

const acs = read('.claude/acs-done.txt');
if (acs) out.push(`- IDs done (must keep passing): ${acs.split(/\r?\n/).filter(Boolean).join(', ') || 'none'}`);

const log = read('.gate/last.log');
if (log) {
  const lines = log.split(/\r?\n/);
  out.push(`- Last gate: ${lines[0]} -> ${lines.filter((l) => l.startsWith('GATE:')).pop() || 'incomplete'}`);
}

const dec = read(W + 'DECISIONS.md');
if (dec) out.push('', `### Last entries of ${W}DECISIONS.md`, ...dec.trimEnd().split(/\r?\n/).slice(-20));

process.stdout.write(out.join('\n') + '\n');
