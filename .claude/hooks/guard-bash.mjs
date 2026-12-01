// PreToolUse (Bash, PowerShell): block gate bypasses and shell writes to protected paths.
// A heuristic speed bump; CI hash checks and CODEOWNERS are the real wall.
import { readInput, allProtected, block } from './protected.mjs';

const input = readInput();
const raw = (input.tool_input || {}).command || '';
if (!raw) process.exit(0);

const fold = (s) => (process.platform === 'win32' ? s.toLowerCase() : s);
const cmd = fold(raw.replace(/\\/g, '/').replace(/(^|[\s"'=])\.\//g, '$1'));

const BYPASS = [
  [/--no-verify\b/, 'skipping git hooks (--no-verify)'],
  [/\bgit\b[^|;&]*\bcommit\b[^|;&]*\s-(?!-)[a-z]*n/, 'skipping git hooks (commit -n)'],
  [/\bgit\b[^|;&]*\bpush\b[^|;&]*(--force\b|--force-with-lease\b|\s-f\b|\s\+\S)/, 'force push'],
  [/core\.hookspath/, 'changing core.hooksPath'],
  [/--(assume-unchanged|skip-worktree)\b/, 'hiding changes from git'],
];
for (const [re, what] of BYPASS) if (re.test(cmd)) block(what);

// The lock script only appends; it is the one sanctioned writer of lock files.
if (/^\s*(bash\s+)?scripts\/lock\.sh\s/.test(cmd) && !/[;&|`$]/.test(cmd)) process.exit(0);

const prot = allProtected().map(fold);
const mentions = (s) => prot.find((p) => (p.endsWith('/') ? s.includes(p) : s.includes(p)));

// Redirect / tee targets that are protected.
for (const m of cmd.matchAll(/(?:>>?|\btee\s+(?:-a\s+)?)\s*["']?([^\s"';|&<>]+)/g)) {
  const hit = mentions(m[1]);
  if (hit) block(`shell write to ${hit}`);
}

// Mutating commands that name a protected path anywhere.
const MUTATORS =
  /\b(sed\s+(-[a-z]*\s+)*-[a-z]*i|perl\s+(-[a-z]*\s+)*-[a-z]*i|rm|mv|cp|truncate|chmod|ln|dd|git\s+(checkout|restore|rm|mv|reset|stash))\b/;
// PowerShell cmdlets, their aliases, and .NET file writes.
const PS_MUTATORS =
  /\b(set-content|add-content|clear-content|out-file|new-item|remove-item|move-item|copy-item|rename-item|set-itemproperty|del|erase|ri|rmdir|rd|move|copy|cpi|mi|ren|rni|sc|ac|ni)\b|\[(system\.)?io\.file\]::/i;
if (MUTATORS.test(cmd) || PS_MUTATORS.test(cmd)) {
  const hit = mentions(cmd);
  if (hit) block(`mutating command touches ${hit}`);
}

process.exit(0);
