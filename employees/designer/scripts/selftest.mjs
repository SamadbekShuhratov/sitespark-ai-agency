#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/designer.js', import.meta.url));
const agent = m.designer;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL designer: no handle()'); process.exit(1); }
console.log('ok designer: agent module loads and exposes handle()');
