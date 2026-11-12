#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/contracts.js', import.meta.url));
const agent = m.contracts;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL contracts: no handle()'); process.exit(1); }
console.log('ok contracts: agent module loads and exposes handle()');
