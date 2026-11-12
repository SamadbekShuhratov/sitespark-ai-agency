#!/usr/bin/env node
// Kit self-test (run by the ai-employees installer with --selftest)
const m = await import(new URL('../../../src/agents/devops.js', import.meta.url));
const agent = m.devops;
if (!agent || typeof agent.handle !== 'function') { console.log('FAIL devops: no handle()'); process.exit(1); }
console.log('ok devops: agent module loads and exposes handle()');
