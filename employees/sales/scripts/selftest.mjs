#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/sales.js', import.meta.url));
const agent = m.sales;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL sales: no handle()'); process.exit(1); }
console.log('ok sales: agent module loads and exposes handle()');
