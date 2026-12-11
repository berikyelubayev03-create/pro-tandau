import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name) {
  const v = env[name];
  if (isProd && !v) {
    console.error(`[config] ${name} орнатылмаған. .env.example файлын қараңыз.`);
    process.exit(1);
  }
  return v;
}

const sessionSecret = required('SESSION_SECRET') || crypto.randomBytes(32).toString('hex');
if (isProd && sessionSecret.length < 32) {
  console.error('[config] SESSION_SECRET кемінде 32 таңбадан тұруы керек.');
  process.exit(1);
}

const adminPassword = env.ADMIN_PASSWORD || '';
if (isProd && adminPassword && adminPassword.length < 10) {
  console.error('[config] ADMIN_PASSWORD кемінде 10 таңбадан тұруы керек.');
  process.exit(1);
}

export const config = {
  isProd,
  port: Number(env.PORT) || 3000,
  host: env.HOST || '0.0.0.0',
  // PostgreSQL қосылым жолы (мысалы, Neon). Бос болса, SQLite файлы қолданылады.
  databaseUrl: env.DATABASE_URL || '',
  dbPath: env.DB_PATH || path.join(ROOT, 'data', 'pro-tandau.db'),
  sessionSecret,
  adminPassword,
  // Сервер прокси (Nginx, Render, Railway) артында тұрса: TRUST_PROXY=1
  trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) || env.TRUST_PROXY : false,
  // Аяқталмаған тесттерді неше күннен кейін өшіру (0 = өшірмеу)
  purgeIncompleteDays: env.PURGE_INCOMPLETE_DAYS ? Number(env.PURGE_INCOMPLETE_DAYS) : 30,
};
