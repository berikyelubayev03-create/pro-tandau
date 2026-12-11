import { config } from './config.js';
import { createApp } from './app.js';

const app = createApp(config);

// Ескі аяқталмаған тесттерді тазалау (жеке деректерді қажетсіз сақтамау үшін)
function purge() {
  if (!config.purgeIncompleteDays) return;
  const cutoff = new Date(Date.now() - config.purgeIncompleteDays * 86400000).toISOString();
  const { changes } = app.locals.stmt.purge.run(cutoff);
  if (changes) console.log(`[purge] ${changes} аяқталмаған тест өшірілді`);
}
purge();
setInterval(purge, 6 * 60 * 60 * 1000).unref();

const server = app.listen(config.port, config.host, () => {
  console.log(`Pro Tandau: http://localhost:${config.port}`);
  if (!config.adminPassword) console.log('[admin] ADMIN_PASSWORD орнатылмаған: әкімші панелі өшірулі.');
});

function shutdown() {
  server.close(() => {
    app.locals.db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
