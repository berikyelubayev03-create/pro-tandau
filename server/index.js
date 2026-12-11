import { config } from './config.js';
import { createApp } from './app.js';

const app = await createApp(config);
const { store } = app.locals;
console.log(`[db] ${store.kind === 'postgres' ? 'PostgreSQL' : `SQLite (${config.dbPath})`}`);
if (config.isProd && store.kind === 'sqlite' && process.env.RENDER) {
  console.warn('[db] ЕСКЕРТУ: Render Free-де файл жүйесі уақытша. DATABASE_URL (Neon) орнатыңыз, әйтпесе деректер жоғалады.');
}

// Ескі аяқталмаған тесттерді тазалау (жеке деректерді қажетсіз сақтамау үшін)
async function purge() {
  if (!config.purgeIncompleteDays) return;
  const cutoff = new Date(Date.now() - config.purgeIncompleteDays * 86400000).toISOString();
  try {
    const changes = await store.purge(cutoff);
    if (changes) console.log(`[purge] ${changes} аяқталмаған тест өшірілді`);
  } catch (e) {
    console.error('[purge]', e.message);
  }
}
purge();
setInterval(purge, 6 * 60 * 60 * 1000).unref();

const server = app.listen(config.port, config.host, () => {
  console.log(`Pro Tandau: http://localhost:${config.port}`);
  if (!config.adminPassword) console.log('[admin] ADMIN_PASSWORD орнатылмаған: әкімші панелі өшірулі.');
});

function shutdown() {
  server.close(async () => {
    await store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
