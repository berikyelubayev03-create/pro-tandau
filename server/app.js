import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ROOT } from './config.js';
import { openDb, parseRow } from './db.js';
import { createAuth, checkPassword } from './auth.js';
import { renderReportPdf } from './pdf.js';
import { toCsv } from './csv.js';
import { QUESTIONS, BLOCKS } from '../shared/questions.js';
import { VALUE_ORDER } from '../shared/catalog.js';
import {
  computeResult, missingQuestions, validateTopValues, isValidRating,
} from '../shared/scoring.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.-]{1,79}$/u;
const QUESTION_IDS = new Set(QUESTIONS.map((q) => q.id));

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Әр блоктың ішінде сұрақтар кездейсоқ ретпен, блоктар 1→4 ретімен */
function makeQuestionOrder() {
  return BLOCKS.flatMap((b) => shuffle(QUESTIONS.filter((q) => q.block === b.id).map((q) => q.id)));
}

const cleanText = (s, max) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const langOf = (v) => (v === 'ru' ? 'ru' : 'kk');

function publicSession(row) {
  return {
    name: row.name,
    grade: row.grade,
    school: row.school,
    lang: row.lang,
    order: row.question_order,
    answers: row.answers,
    topValues: row.top_values,
    status: row.status,
    feedback: row.feedback,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

export function createApp(config) {
  const { db, stmt } = openDb(config.dbPath);
  const auth = createAuth({ secret: config.sessionSecret, secure: config.isProd });
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'"],
        'connect-src': ["'self'"],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: config.isProd,
  }));

  // Мектепте бір IP артында бүкіл сынып отыруы мүмкін, сондықтан шектеулер кең
  const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5000, standardHeaders: 'draft-7', legacyHeaders: false });
  const createLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false });
  const pdfLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false });
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true });

  app.use('/api', apiLimiter, express.json({ limit: '20kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Күйді өзгертетін сұраулар тек JSON (CSRF-тен қосымша қорғаныс)
    if (['POST', 'PUT'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ error: 'json_required' });
    }
    next();
  });

  // ---------- Оқушы API
  function loadSession(req, res, next) {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json({ error: 'not_found' });
    const row = parseRow(stmt.byToken.get(token));
    if (!row) return res.status(404).json({ error: 'not_found' });
    req.session = row;
    next();
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.post('/api/sessions', createLimiter, (req, res) => {
    const name = cleanText(req.body?.name, 80);
    const grade = Number(req.body?.grade);
    const school = cleanText(req.body?.school, 120);
    const lang = langOf(req.body?.lang);
    if (!NAME_RE.test(name) || name.length < 2) return res.status(400).json({ error: 'invalid_name' });
    if (![9, 10, 11].includes(grade)) return res.status(400).json({ error: 'invalid_grade' });
    if (req.body?.consent !== true) return res.status(400).json({ error: 'consent_required' });

    const token = crypto.randomBytes(24).toString('base64url');
    const order = makeQuestionOrder();
    stmt.insert.run(token, name, grade, school, lang, new Date().toISOString(), JSON.stringify(order));
    const row = parseRow(stmt.byToken.get(token));
    res.status(201).json({ token, session: publicSession(row) });
  });

  app.get('/api/sessions/:token', loadSession, (req, res) => {
    res.json({ session: publicSession(req.session) });
  });

  app.put('/api/sessions/:token/answers', loadSession, (req, res) => {
    const s = req.session;
    if (s.status !== 'in_progress') return res.status(409).json({ error: 'already_submitted' });
    const incoming = req.body?.answers;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return res.status(400).json({ error: 'invalid_answers' });
    const entries = Object.entries(incoming);
    if (entries.length === 0 || entries.length > QUESTIONS.length) return res.status(400).json({ error: 'invalid_answers' });
    const answers = { ...s.answers };
    for (const [k, v] of entries) {
      const id = Number(k);
      if (!QUESTION_IDS.has(id) || !isValidRating(v)) return res.status(400).json({ error: 'invalid_answers', question: k });
      answers[id] = v;
    }
    stmt.saveAnswers.run(JSON.stringify(answers), langOf(req.body?.lang ?? s.lang), s.id);
    res.json({ saved: entries.length, answered: Object.keys(answers).length });
  });

  app.put('/api/sessions/:token/top-values', loadSession, (req, res) => {
    const s = req.session;
    if (s.status !== 'in_progress') return res.status(409).json({ error: 'already_submitted' });
    const values = req.body?.values;
    if (!Array.isArray(values) || values.length > 3 || new Set(values).size !== values.length
      || !values.every((v) => VALUE_ORDER.includes(v))) {
      return res.status(400).json({ error: 'invalid_values' });
    }
    stmt.saveTopValues.run(JSON.stringify(values), s.id);
    res.json({ saved: true });
  });

  app.post('/api/sessions/:token/submit', loadSession, (req, res) => {
    const s = req.session;
    if (s.status !== 'in_progress') {
      return res.json({ status: s.status });
    }
    const missing = missingQuestions(s.answers);
    if (missing.length) return res.status(400).json({ error: 'incomplete', missing });
    if (!validateTopValues(s.top_values)) return res.status(400).json({ error: 'values_required' });
    const result = computeResult(s.answers, s.top_values);
    stmt.complete.run(result.status, JSON.stringify(result), langOf(req.body?.lang ?? s.lang), s.id);
    res.json({ status: result.status });
  });

  app.get('/api/sessions/:token/result', loadSession, (req, res) => {
    const s = req.session;
    if (s.status !== 'completed') return res.status(409).json({ error: 'not_completed', status: s.status });
    res.json({ session: publicSession(s), result: s.result });
  });

  app.get('/api/sessions/:token/report.pdf', pdfLimiter, loadSession, (req, res) => {
    const s = req.session;
    if (s.status !== 'completed') return res.status(409).json({ error: 'not_completed' });
    const lang = langOf(req.query.lang);
    const safeName = s.name.replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 40) || 'report';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="pro-tandau.pdf"; filename*=UTF-8''${encodeURIComponent(`Pro_Tandau_${safeName}.pdf`)}`);
    renderReportPdf(s, lang, res);
  });

  app.post('/api/sessions/:token/feedback', loadSession, (req, res) => {
    const rating = Number(req.body?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'invalid_rating' });
    if (req.session.status !== 'completed') return res.status(409).json({ error: 'not_completed' });
    stmt.feedback.run(rating, req.session.id);
    res.json({ saved: true });
  });

  // ---------- Әкімші API
  app.post('/api/admin/login', loginLimiter, (req, res) => {
    if (!config.adminPassword) return res.status(503).json({ error: 'admin_disabled' });
    if (!checkPassword(req.body?.password, config.adminPassword)) return res.status(401).json({ error: 'wrong_password' });
    auth.issue(res);
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (req, res) => {
    auth.clear(res);
    res.json({ ok: true });
  });

  app.get('/api/admin/me', (req, res) => {
    res.json({ authed: auth.isAuthed(req), enabled: Boolean(config.adminPassword) });
  });

  const admin = express.Router();
  admin.use(auth.requireAdmin);

  const summaryOf = (row) => ({
    id: row.id,
    name: row.name,
    grade: row.grade,
    school: row.school,
    lang: row.lang,
    status: row.status,
    answered: Object.keys(row.answers).length,
    feedback: row.feedback,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    hollandCode: row.result?.hollandCode?.join('-') || null,
    topSectors: row.result?.status === 'completed'
      ? row.result.topSectors.map((id) => ({ id, percent: row.result.sectors.find((x) => x.id === id).percent }))
      : [],
  });

  function querySessions(q) {
    const where = [];
    const params = [];
    if (['in_progress', 'completed', 'invalid'].includes(q.status)) { where.push('status = ?'); params.push(q.status); }
    if (['9', '10', '11'].includes(String(q.grade))) { where.push('grade = ?'); params.push(Number(q.grade)); }
    const search = cleanText(q.q, 80);
    if (search) { where.push('(name LIKE ? ESCAPE \'\\\' OR school LIKE ? ESCAPE \'\\\')'); const like = `%${search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`; params.push(like, like); }
    return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  admin.get('/sessions', (req, res) => {
    const { sql, params } = querySessions(req.query);
    const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
    const size = 50;
    const total = db.prepare(`SELECT COUNT(*) AS n FROM sessions ${sql}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM sessions ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, size, (page - 1) * size);
    res.json({ total, page, pageSize: size, items: rows.map((r) => summaryOf(parseRow(r))) });
  });

  admin.get('/stats', (req, res) => {
    const counts = Object.fromEntries(stmt.stats.all().map((r) => [r.status, r.n]));
    const fb = stmt.avgFeedback.get();
    res.json({ counts, feedback: { avg: fb.avg ? Math.round(fb.avg * 10) / 10 : null, n: fb.n } });
  });

  admin.get('/sessions/:id', (req, res) => {
    const row = parseRow(stmt.byId.get(Number(req.params.id) || 0));
    if (!row) return res.status(404).json({ error: 'not_found' });
    res.json({ ...summaryOf(row), token: row.token, result: row.result, topValues: row.top_values });
  });

  admin.delete('/sessions/:id', (req, res) => {
    const info = stmt.delete.run(Number(req.params.id) || 0);
    if (!info.changes) return res.status(404).json({ error: 'not_found' });
    res.json({ deleted: true });
  });

  admin.get('/export.csv', (req, res) => {
    const { sql, params } = querySessions(req.query);
    const rows = db.prepare(`SELECT * FROM sessions ${sql} ORDER BY id`).all(...params).map(parseRow);
    const csv = toCsv(rows, langOf(req.query.lang));
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pro-tandau-${stamp}.csv"`);
    res.send(csv);
  });

  app.use('/api/admin', admin);
  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  // ---------- Статикалық файлдар
  const staticOpts = { maxAge: config.isProd ? '1h' : 0, index: false };
  app.use('/shared', express.static(path.join(ROOT, 'shared'), staticOpts));
  app.use('/fonts/inter', express.static(path.join(ROOT, 'node_modules', '@fontsource', 'inter', 'files'), { maxAge: '30d', immutable: true }));
  app.use(express.static(path.join(ROOT, 'public'), staticOpts));
  app.get('/admin', (req, res) => res.sendFile(path.join(ROOT, 'public', 'admin.html')));
  app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));
  app.use((req, res) => res.status(404).sendFile(path.join(ROOT, 'public', 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  });

  app.locals.stmt = stmt;
  app.locals.db = db;
  return app;
}
