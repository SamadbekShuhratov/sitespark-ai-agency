import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAssign } from '../src/chat.js';
import { parseRequest, toLead, buildQuery } from '../src/agents/scout.js';
import { parsePostRequest } from '../src/agents/designer.js';
import { parseDeadline, hashPassword, verifyPassword, encrypt, decrypt, slugify, dayKey } from '../src/util.js';
import { redact } from '../src/log.js';
import { resolveAgent } from '../src/employees.js';
import { routeGoal } from '../src/agents/pm.js';
import { buildSite } from '../src/sitegen/index.js';
import { selfCheck } from '../src/agents/developer.js';

test('chat task parser', () => {
  const a = parseAssign('Assign a new task to the Content Writer: write 3 LinkedIn posts about our new service, due tomorrow.');
  assert.equal(a.agent.id, 'designer'); assert.equal(a.title, 'Write 3 LinkedIn posts about our new service');
  assert.equal(a.deadline, parseDeadline('tomorrow'));
  assert.equal(parseAssign('assign task to QA: urgent check the Lola site').priority, 'Urgent');
  assert.match(parseAssign('assign task to the janitor: mop').error, /could not find/);
});

test('agent resolution & PM routing', () => {
  assert.equal(resolveAgent('the content writer').id, 'designer');
  assert.equal(resolveAgent('Lead Scout').id, 'scout');
  assert.equal(routeGoal('Find 5 dentists in Samarkand without a website'), 'scout');
  assert.equal(routeGoal('Deploy the site and check DNS'), 'devops');
  assert.equal(routeGoal('Write 2 Instagram posts'), 'designer');
});

test('scout parsing and lead mapping', () => {
  assert.deepEqual(parseRequest('Find 7 cafes in Samarkand without a website', { city: 'Tashkent', limit: 10 }), { city: 'Samarkand', category: 'cafe', limit: 7 });
  const l = toLead({ type: 'node', id: 5, lat: 1, lon: 2, tags: { name: 'X', amenity: 'dentist', phone: '1', email: 'a@b.c' } }, 'Bukhara');
  assert.equal(l.score, 7); assert.equal(l.sourceUrl, 'https://www.openstreetmap.org/node/5');
  assert.match(buildQuery('Tashkent', null, 10), /\[!"website"\]/);
});

test('post request parsing', () => {
  assert.deepEqual(parsePostRequest('write 3 LinkedIn posts about our new service').platforms, ['linkedin']);
  assert.equal(parsePostRequest('2 linkedin and 1 instagram post').count, 3);
});

test('crypto helpers & log redaction', () => {
  const h = hashPassword('s3cret-pass'); assert.ok(verifyPassword('s3cret-pass', h)); assert.ok(!verifyPassword('nope', h));
  assert.equal(decrypt(encrypt('hello')), 'hello'); assert.equal(decrypt('garbage'), null);
  assert.deepEqual(redact({ password: 'x', nested: { apiKey: 'y', ok: 1 } }), { password: '[redacted]', nested: { apiKey: '[redacted]', ok: 1 } });
  assert.equal(slugify('Choyxona Navro‘z'), 'choyxona-navroz');
  assert.match(dayKey(), /^\d{4}-\d{2}-\d{2}$/);
});

test('site generator passes developer self-check for every package', () => {
  for (const pages of [['index'], ['index', 'services', 'about', 'contact'], ['index', 'services', 'about', 'contact', 'booking']]) {
    const { files } = buildSite({ slug: 'x', pages, brief: { name: 'Test <Biz>', category: 'amenity:cafe', city: 'Tashkent', services: [] } }, { apiBase: 'https://agency.example' });
    assert.deepEqual(selfCheck(files, pages), []);
    assert.ok(!files['index.html'].includes('<Biz>'), 'HTML is escaped');
  }
});
