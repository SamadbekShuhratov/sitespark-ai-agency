#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/scout.js', import.meta.url));
const agent = m.scout;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL scout: no handle()'); process.exit(1); }
console.log('ok scout: agent module loads and exposes handle()');
