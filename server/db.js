import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS sessions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      token         TEXT    NOT NULL UNIQUE,
      name          TEXT    NOT NULL,
      grade         INTEGER NOT NULL CHECK (grade IN (9, 10, 11)),
      school        TEXT    NOT NULL DEFAULT '',
      lang          TEXT    NOT NULL DEFAULT 'kk' CHECK (lang IN ('kk', 'ru')),
      consent_at    TEXT    NOT NULL,
      question_order TEXT   NOT NULL,
      answers       TEXT    NOT NULL DEFAULT '{}',
      top_values    TEXT    NOT NULL DEFAULT '[]',
      status        TEXT    NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'invalid')),
      result        TEXT,
      feedback      INTEGER CHECK (feedback BETWEEN 1 AND 5),
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      completed_at  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
    CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at);
  `);

  const stmt = {
    insert: db.prepare(`INSERT INTO sessions (token, name, grade, school, lang, consent_at, question_order)
                        VALUES (?, ?, ?, ?, ?, ?, ?)`),
    byToken: db.prepare('SELECT * FROM sessions WHERE token = ?'),
    byId: db.prepare('SELECT * FROM sessions WHERE id = ?'),
    saveAnswers: db.prepare(`UPDATE sessions SET answers = ?, lang = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                             WHERE id = ? AND status = 'in_progress'`),
    saveTopValues: db.prepare(`UPDATE sessions SET top_values = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                               WHERE id = ? AND status = 'in_progress'`),
    complete: db.prepare(`UPDATE sessions SET status = ?, result = ?, lang = ?,
                            completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                          WHERE id = ? AND status = 'in_progress'`),
    feedback: db.prepare(`UPDATE sessions SET feedback = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                          WHERE id = ? AND status = 'completed'`),
    delete: db.prepare('DELETE FROM sessions WHERE id = ?'),
    purge: db.prepare(`DELETE FROM sessions WHERE status = 'in_progress' AND updated_at < ?`),
    stats: db.prepare(`SELECT status, COUNT(*) AS n FROM sessions GROUP BY status`),
    avgFeedback: db.prepare(`SELECT AVG(feedback) AS avg, COUNT(feedback) AS n FROM sessions WHERE feedback IS NOT NULL`),
  };

  return { db, stmt };
}

export function parseRow(row) {
  if (!row) return null;
  return {
    ...row,
    question_order: JSON.parse(row.question_order),
    answers: JSON.parse(row.answers),
    top_values: JSON.parse(row.top_values),
    result: row.result ? JSON.parse(row.result) : null,
  };
}
