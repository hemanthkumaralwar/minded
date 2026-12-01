// PreToolUse (Edit|Write|MultiEdit|NotebookEdit): block edits to locked tests and gate infrastructure.
import { readInput, toRel, protectedReason, block } from './protected.mjs';

const input = readInput();
const ti = input.tool_input || {};
const target = ti.file_path || ti.notebook_path;
if (!target) process.exit(0);

const rel = toRel(target);
const reason = protectedReason(rel);
if (reason) block(`${rel} is a ${reason}.`);
process.exit(0);
