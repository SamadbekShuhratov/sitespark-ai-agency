#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/pm.js', import.meta.url));
const agent = m.pm;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL pm: no handle()'); process.exit(1); }
console.log('ok pm: agent module loads and exposes handle()');
