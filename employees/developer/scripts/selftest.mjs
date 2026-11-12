#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/developer.js', import.meta.url));
const agent = m.developer;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL developer: no handle()'); process.exit(1); }
console.log('ok developer: agent module loads and exposes handle()');
