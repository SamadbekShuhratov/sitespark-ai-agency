#!/usr/bin/env node
// Usage: node scripts/hash-password.mjs "my strong password"  -> put the output in BOSS_PASSWORD_HASH
import { hashPassword } from '../src/util.js';
const pw = process.argv[2];
if (!pw || pw.length < 10) { console.error('Give a password of at least 10 characters.'); process.exit(1); }
console.log(hashPassword(pw));
