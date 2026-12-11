// Дерекқор қабаты: DATABASE_URL берілсе PostgreSQL (мысалы, Neon), әйтпесе SQLite файлы.
// Екі нұсқаның да интерфейсі бірдей және асинхронды.
import fs from 'node:fs';
import path from 'node:path';

const FILTER_STATUSES = ['in_progress', 'completed', 'invalid'];

/** Сүзгілерді SQL шартына айналдырады. ph(i) — параметр белгісі ($1 немесе ?) */
function buildWhere(filters, ph) {
  const where = [];
  const params = [];
  if (FILTER_STATUSES.includes(filters.status)) { params.push(filters.status); where.push(`status = ${ph(params.length)}`); }
  if ([9, 10, 11].includes(Number(filters.grade))) { params.push(Number(filters.grade)); where.push(`grade = ${ph(params.length)}`); }
  if (filters.search) {
    const like = `%${filters.search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    params.push(like);
    const a = ph(params.length);
    params.push(like);
    const b = ph(params.length);
    where.push(`(LOWER(name) LIKE LOWER(${a}) ESCAPE '\\' OR LOWER(school) LIKE LOWER(${b}) ESCAPE '\\')`);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function parseRow(row) {
  if (!row) return null;
  const j = (v, d) => (v === null || v === undefined ? d : typeof v === 'string' ? JSON.parse(v) : v);
  return {
    ...row,
    id: Number(row.id),
    grade: Number(row.grade),
    feedback: row.feedback === null || row.feedback === undefined ? null : Number(row.feedback),
    question_order: j(row.question_order, []),
    answers: j(row.answers, {}),
    top_values: j(row.top_values, []),
    result: j(row.result, null),
  };
}

// ---------------------------------------------------------------- SQLite
async function openSqlite(dbPath) {
  const { DatabaseSync } = await import('node:sqlite');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sessions (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      token          TEXT    NOT NULL UNIQUE,
      name           TEXT    NOT NULL,
      grade          INTEGER NOT NULL CHECK (grade IN (9, 10, 11)),
      school         TEXT    NOT NULL DEFAULT '',
      lang           TEXT    NOT NULL DEFAULT 'kk' CHECK (lang IN ('kk', 'ru')),
      consent_at     TEXT    NOT NULL,
      question_order TEXT    NOT NULL,
      answers        TEXT    NOT NULL DEFAULT '{}',
      top_values     TEXT    NOT NULL DEFAULT '[]',
      status         TEXT    NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'invalid')),
      result         TEXT,
      feedback       INTEGER CHECK (feedback BETWEEN 1 AND 5),
      created_at     TEXT    NOT NULL DEFAULT (${NOW}),
      updated_at     TEXT    NOT NULL DEFAULT (${NOW}),
      completed_at   TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
    CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at);
  `);
  const q = (sql) => db.prepare(sql);
  const s = {
    insert: q('INSERT INTO sessions (token, name, grade, school, lang, consent_at, question_order) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    byToken: q('SELECT * FROM sessions WHERE token = ?'),
    byId: q('SELECT * FROM sessions WHERE id = ?'),
    // json_patch жауаптарды атомарлы түрде біріктіреді
    saveAnswers: q(`UPDATE sessions SET answers = json_patch(answers, ?), lang = ?, updated_at = ${NOW} WHERE id = ? AND status = 'in_progress'`),
    saveTopValues: q(`UPDATE sessions SET top_values = ?, updated_at = ${NOW} WHERE id = ? AND status = 'in_progress'`),
    complete: q(`UPDATE sessions SET status = ?, result = ?, lang = ?, completed_at = ${NOW}, updated_at = ${NOW} WHERE id = ? AND status = 'in_progress'`),
    feedback: q(`UPDATE sessions SET feedback = ?, updated_at = ${NOW} WHERE id = ? AND status = 'completed'`),
    delete: q('DELETE FROM sessions WHERE id = ?'),
    purge: q("DELETE FROM sessions WHERE status = 'in_progress' AND updated_at < ?"),
    stats: q('SELECT status, COUNT(*) AS n FROM sessions GROUP BY status'),
    avgFeedback: q('SELECT AVG(feedback) AS avg, COUNT(feedback) AS n FROM sessions WHERE feedback IS NOT NULL'),
  };
  const ph = () => '?';
  return {
    kind: 'sqlite',
    async insert(r) {
      s.insert.run(r.token, r.name, r.grade, r.school, r.lang, r.consentAt, JSON.stringify(r.order));
      return parseRow(s.byToken.get(r.token));
    },
    async byToken(token) { return parseRow(s.byToken.get(token)); },
    async byId(id) { return parseRow(s.byId.get(id)); },
    async saveAnswers(id, answers, lang) { return s.saveAnswers.run(JSON.stringify(answers), lang, id).changes; },
    async saveTopValues(id, values) { return s.saveTopValues.run(JSON.stringify(values), id).changes; },
    async complete(id, status, result, lang) { return s.complete.run(status, JSON.stringify(result), lang, id).changes; },
    async feedback(id, rating) { return s.feedback.run(rating, id).changes; },
    async delete(id) { return s.delete.run(id).changes; },
    async purge(cutoff) { return s.purge.run(cutoff).changes; },
    async stats() {
      const counts = Object.fromEntries(s.stats.all().map((r) => [r.status, Number(r.n)]));
      const fb = s.avgFeedback.get();
      return { counts, avgFeedback: fb.avg === null ? null : Number(fb.avg), feedbackCount: Number(fb.n) };
    },
    async list(filters, limit, offset) {
      const { sql, params } = buildWhere(filters, ph);
      const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM sessions ${sql}`).get(...params).n);
      const rows = db.prepare(`SELECT * FROM sessions ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
      return { total, rows: rows.map(parseRow) };
    },
    async all(filters) {
      const { sql, params } = buildWhere(filters, ph);
      return db.prepare(`SELECT * FROM sessions ${sql} ORDER BY id`).all(...params).map(parseRow);
    },
    async close() { db.close(); },
  };
}

// ---------------------------------------------------------------- PostgreSQL
async function openPostgres(url) {
  const { default: pg } = await import('pg');
  const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  const pool = new pg.Pool({
    connectionString: url,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000, // Neon ұйықтап тұрса, оянуына уақыт керек
    ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: true },
  });
  pool.on('error', (e) => console.error('[pg]', e.message));
  const NOW = `to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id             BIGSERIAL PRIMARY KEY,
      token          TEXT     NOT NULL UNIQUE,
      name           TEXT     NOT NULL,
      grade          SMALLINT NOT NULL CHECK (grade IN (9, 10, 11)),
      school         TEXT     NOT NULL DEFAULT '',
      lang           TEXT     NOT NULL DEFAULT 'kk' CHECK (lang IN ('kk', 'ru')),
      consent_at     TEXT     NOT NULL,
      question_order JSONB    NOT NULL,
      answers        JSONB    NOT NULL DEFAULT '{}'::jsonb,
      top_values     JSONB    NOT NULL DEFAULT '[]'::jsonb,
      status         TEXT     NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'invalid')),
      result         JSONB,
      feedback       SMALLINT CHECK (feedback BETWEEN 1 AND 5),
      created_at     TEXT     NOT NULL DEFAULT ${NOW},
      updated_at     TEXT     NOT NULL DEFAULT ${NOW},
      completed_at   TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
    CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at);
  `);
  const one = async (sql, params) => parseRow((await pool.query(sql, params)).rows[0]);
  const count = async (sql, params) => (await pool.query(sql, params)).rowCount;
  const ph = (i) => `$${i}`;
  return {
    kind: 'postgres',
    async insert(r) {
      return one(`INSERT INTO sessions (token, name, grade, school, lang, consent_at, question_order)
                  VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING *`,
      [r.token, r.name, r.grade, r.school, r.lang, r.consentAt, JSON.stringify(r.order)]);
    },
    byToken: (token) => one('SELECT * FROM sessions WHERE token = $1', [token]),
    byId: (id) => one('SELECT * FROM sessions WHERE id = $1', [id]),
    saveAnswers: (id, answers, lang) => count(`UPDATE sessions SET answers = answers || $1::jsonb, lang = $2, updated_at = ${NOW}
                                               WHERE id = $3 AND status = 'in_progress'`, [JSON.stringify(answers), lang, id]),
    saveTopValues: (id, values) => count(`UPDATE sessions SET top_values = $1::jsonb, updated_at = ${NOW}
                                          WHERE id = $2 AND status = 'in_progress'`, [JSON.stringify(values), id]),
    complete: (id, status, result, lang) => count(`UPDATE sessions SET status = $1, result = $2::jsonb, lang = $3, completed_at = ${NOW}, updated_at = ${NOW}
                                                   WHERE id = $4 AND status = 'in_progress'`, [status, JSON.stringify(result), lang, id]),
    feedback: (id, rating) => count(`UPDATE sessions SET feedback = $1, updated_at = ${NOW} WHERE id = $2 AND status = 'completed'`, [rating, id]),
    delete: (id) => count('DELETE FROM sessions WHERE id = $1', [id]),
    purge: (cutoff) => count("DELETE FROM sessions WHERE status = 'in_progress' AND updated_at < $1", [cutoff]),
    async stats() {
      const st = await pool.query('SELECT status, COUNT(*) AS n FROM sessions GROUP BY status');
      const fb = (await pool.query('SELECT AVG(feedback) AS avg, COUNT(feedback) AS n FROM sessions WHERE feedback IS NOT NULL')).rows[0];
      return {
        counts: Object.fromEntries(st.rows.map((r) => [r.status, Number(r.n)])),
        avgFeedback: fb.avg === null ? null : Number(fb.avg),
        feedbackCount: Number(fb.n),
      };
    },
    async list(filters, limit, offset) {
      const { sql, params } = buildWhere(filters, ph);
      const total = Number((await pool.query(`SELECT COUNT(*) AS n FROM sessions ${sql}`, params)).rows[0].n);
      const rows = (await pool.query(`SELECT * FROM sessions ${sql} ORDER BY id DESC LIMIT ${ph(params.length + 1)} OFFSET ${ph(params.length + 2)}`, [...params, limit, offset])).rows;
      return { total, rows: rows.map(parseRow) };
    },
    async all(filters) {
      const { sql, params } = buildWhere(filters, ph);
      return (await pool.query(`SELECT * FROM sessions ${sql} ORDER BY id`, params)).rows.map(parseRow);
    },
    close: () => pool.end(),
  };
}

export async function openStore({ databaseUrl, dbPath }) {
  return databaseUrl ? openPostgres(databaseUrl) : openSqlite(dbPath);
}
