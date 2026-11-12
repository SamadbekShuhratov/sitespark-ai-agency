#!/usr/bin/env node
// SiteSpark AI Web Agency — Boss Command Center + 7+1 autonomous AI employees.
import { createApp } from './src/app.js';
import { config } from './src/config.js';

const app = createApp();
await app.start(config.port);

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await app.stop(); process.exit(0); });
process.on('unhandledRejection', (e) => app.log.error('process', `Unhandled rejection: ${e?.message || e}`));
