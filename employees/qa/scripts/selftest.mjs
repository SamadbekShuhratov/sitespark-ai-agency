#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/qa.js', import.meta.url));
const agent = m.qa;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL qa: no handle()'); process.exit(1); }
console.log('ok qa: agent module loads and exposes handle()');
