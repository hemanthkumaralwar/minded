// Shared list of paths the agent must not modify directly.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const fold = (s) => (process.platform === 'win32' ? s.toLowerCase() : s);

// Gate infrastructure: changing these would let the agent weaken its own checks.
const INFRA = [
  'scripts/gate.sh',
  'scripts/lock.sh',
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.claude/hooks/',
  '.claude/locks',
  '.claude/acs-done.txt',
  '.githooks/',
  '.github/workflows/',
  '.github/CODEOWNERS',
  // Only the human approves the mock UI.
  '.workflow/mockup/APPROVED.md',
];

export function readInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

export function lockedTests() {
  try {
    return readFileSync(path.join(root, '.claude/locks'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => l.slice(l.indexOf(' ') + 1));
  } catch {
    return [];
  }
}

// Repo-relative, forward slashes; null if outside the repo.
export function toRel(p) {
  const rel = path.relative(root, path.resolve(root, p)).split(path.sep).join('/');
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

// Returns a reason string if rel is protected, else null.
export function protectedReason(rel) {
  if (!rel) return null;
  const r = fold(rel);
  for (const p of INFRA) {
    const f = fold(p);
    if (p.endsWith('/') ? r.startsWith(f) : r === f) return 'gate infrastructure';
  }
  if (lockedTests().some((t) => fold(t) === r)) return 'locked test';
  return null;
}

// Every protected path, for scanning shell commands.
export function allProtected() {
  return [...INFRA, ...lockedTests()];
}

export function block(msg) {
  process.stderr.write(
    `BLOCKED: ${msg}\nLocked tests and gate infrastructure are read-only for the agent. ` +
      `If one is wrong, stop and ask the human. Do not look for another way to change it.\n`,
  );
  process.exit(2);
}
