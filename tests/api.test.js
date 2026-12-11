import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { QUESTIONS } from '../shared/questions.js';

let server;
let app;
let base;
const ADMIN_PASSWORD = 'test-admin-password-123';

before(async () => {
  // TEST_DATABASE_URL берілсе, тесттер PostgreSQL-мен өтеді
  app = await createApp({
    isProd: false, dbPath: ':memory:', databaseUrl: process.env.TEST_DATABASE_URL || '', sessionSecret: 'x'.repeat(40), adminPassword: ADMIN_PASSWORD, trustProxy: false,
  });
  if (process.env.TEST_DATABASE_URL) await app.locals.store.purge('9999');
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await app.locals.store.close(); });

const json = (method, url, body, headers = {}) => fetch(base + url, {
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});

function sampleAnswers() {
  const a = {};
  for (const q of QUESTIONS) a[q.id] = ((q.id * 7) % 4) + 1;
  return a;
}

async function createSession(extra = {}) {
  const res = await json('POST', '/api/sessions', { name: 'Аружан Сейітова', grade: 10, lang: 'kk', consent: true, ...extra });
  assert.equal(res.status, 201);
  return res.json();
}

test('creating a session validates input', async () => {
  assert.equal((await json('POST', '/api/sessions', { name: 'A', grade: 10, consent: true })).status, 400);
  assert.equal((await json('POST', '/api/sessions', { name: 'Аружан', grade: 8, consent: true })).status, 400);
  assert.equal((await json('POST', '/api/sessions', { name: 'Аружан', grade: 10 })).status, 400);
  assert.equal((await json('POST', '/api/sessions', { name: '12345', grade: 10, consent: true })).status, 400);
  const { token, session } = await createSession();
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(session.order.length, 76);
  // блоктар ретімен: алғашқы 36 сұрақ 1-блоктан
  assert.ok(session.order.slice(0, 36).every((id) => id <= 36));
  assert.ok(session.order.slice(66).every((id) => id >= 67));
});

test('full flow: autosave, resume, submit, result, pdf, feedback', async () => {
  const { token } = await createSession();
  const answers = sampleAnswers();
  const ids = Object.keys(answers);
  // бөліп сақтау (автосақтау)
  for (let i = 0; i < ids.length; i += 20) {
    const part = Object.fromEntries(ids.slice(i, i + 20).map((k) => [k, answers[k]]));
    const r = await json('PUT', `/api/sessions/${token}/answers`, { answers: part });
    assert.equal(r.status, 200);
  }
  // жарамсыз жауап
  assert.equal((await json('PUT', `/api/sessions/${token}/answers`, { answers: { 1: 5 } })).status, 400);
  assert.equal((await json('PUT', `/api/sessions/${token}/answers`, { answers: { 999: 2 } })).status, 400);

  // құндылықсыз жіберу мүмкін емес
  assert.equal((await json('POST', `/api/sessions/${token}/submit`, {})).status, 400);
  assert.equal((await json('PUT', `/api/sessions/${token}/top-values`, { values: ['income', 'x'] })).status, 400);
  assert.equal((await json('PUT', `/api/sessions/${token}/top-values`, { values: ['benefit', 'growth', 'balance'] })).status, 200);

  // жалғастыру
  const resumed = await (await fetch(`${base}/api/sessions/${token}`)).json();
  assert.equal(Object.keys(resumed.session.answers).length, 76);
  assert.deepEqual(resumed.session.topValues, ['benefit', 'growth', 'balance']);

  const sub = await (await json('POST', `/api/sessions/${token}/submit`, { lang: 'ru' })).json();
  assert.equal(sub.status, 'completed');
  // жібергеннен кейін өзгертуге болмайды
  assert.equal((await json('PUT', `/api/sessions/${token}/answers`, { answers: { 1: 1 } })).status, 409);

  const res = await (await fetch(`${base}/api/sessions/${token}/result`)).json();
  assert.equal(res.result.status, 'completed');
  assert.equal(res.result.topProfessions.length, 5);

  for (const lang of ['kk', 'ru']) {
    const pdf = await fetch(`${base}/api/sessions/${token}/report.pdf?lang=${lang}`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    const buf = Buffer.from(await pdf.arrayBuffer());
    assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(buf.length > 10000);
  }

  assert.equal((await json('POST', `/api/sessions/${token}/feedback`, { rating: 6 })).status, 400);
  assert.equal((await json('POST', `/api/sessions/${token}/feedback`, { rating: 5 })).status, 200);
});

test('uniform answers are marked invalid and get no result', async () => {
  const { token } = await createSession();
  const a = {};
  for (const q of QUESTIONS) a[q.id] = 3;
  await json('PUT', `/api/sessions/${token}/answers`, { answers: a });
  await json('PUT', `/api/sessions/${token}/top-values`, { values: ['income', 'stability', 'growth'] });
  const sub = await (await json('POST', `/api/sessions/${token}/submit`, {})).json();
  assert.equal(sub.status, 'invalid');
  assert.equal((await fetch(`${base}/api/sessions/${token}/result`)).status, 409);
});

test('unknown or malformed tokens return 404', async () => {
  assert.equal((await fetch(`${base}/api/sessions/abc`)).status, 404);
  assert.equal((await fetch(`${base}/api/sessions/${'a'.repeat(32)}`)).status, 404);
});

test('non-JSON writes are rejected', async () => {
  const r = await fetch(`${base}/api/sessions`, { method: 'POST', body: 'name=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.status, 415);
});

test('admin: login required, list, detail, export, delete', async () => {
  assert.equal((await fetch(`${base}/api/admin/sessions`)).status, 401);
  assert.equal((await json('POST', '/api/admin/login', { password: 'wrong' })).status, 401);
  const login = await json('POST', '/api/admin/login', { password: ADMIN_PASSWORD });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(login.headers.get('set-cookie'), /HttpOnly/i);

  const list = await (await fetch(`${base}/api/admin/sessions?status=completed`, { headers: { cookie } })).json();
  assert.ok(list.total >= 1);
  assert.ok(list.items.every((i) => i.status === 'completed'));

  const search = await (await fetch(`${base}/api/admin/sessions?q=${encodeURIComponent('Аружан')}`, { headers: { cookie } })).json();
  assert.ok(search.total >= 1);

  const detail = await (await fetch(`${base}/api/admin/sessions/${list.items[0].id}`, { headers: { cookie } })).json();
  assert.ok(detail.token && detail.result);

  const csv = await fetch(`${base}/api/admin/export.csv`, { headers: { cookie } });
  const bytes = Buffer.from(await csv.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const text = bytes.toString('utf8');
  assert.ok(text.includes('Аружан'));

  const stats = await (await fetch(`${base}/api/admin/stats`, { headers: { cookie } })).json();
  assert.ok(stats.counts.completed >= 1);

  const del = await fetch(`${base}/api/admin/sessions/${list.items[0].id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal(del.status, 200);

  // бұрмаланған cookie
  const bad = await fetch(`${base}/api/admin/sessions`, { headers: { cookie: `${cookie}x` } });
  assert.equal(bad.status, 401);
});

test('security headers are set', async () => {
  const r = await fetch(`${base}/`);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-powered-by'), null);
});
