#!/usr/bin/env node
// Runs every employee kit's self-test (same contract as the ai-employees installer).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'employees');
let ok = true;
for (const id of fs.readdirSync(root)) {
  const s = path.join(root, id, 'scripts', 'selftest.mjs'); if (!fs.existsSync(s)) continue;
  const r = spawnSync(process.execPath, [s, '--selftest'], { encoding: 'utf8' });
  console.log((r.status === 0 ? 'ok    ' : 'FAIL  ') + (r.stdout || r.stderr).trim());
  if (r.status !== 0) ok = false;
}
process.exit(ok ? 0 : 1);
