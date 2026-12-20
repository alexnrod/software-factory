import { fileURLToPath } from 'node:url';
import { createDb, DEFAULT_DATABASE_URL } from '../db/connection.js';
import { createJobQueue } from '../jobs/queue.js';
import { pushFromEnv } from './push.js';
import { createServer } from './server.js';
import { registerWeb } from './web.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: settings come from the environment or the defaults.
}

const db = createDb();
// Only sends jobs; the engine worker processes them.
const queue = await createJobQueue(db, process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const app = createServer(db, { logger: true }, pushFromEnv(), queue);
registerWeb(app, fileURLToPath(new URL('../../../web/dist', import.meta.url)));
app.addHook('onClose', async () => {
  await queue.stop();
  await db.$client.end();
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
// 127.0.0.1 by default: there is no authentication, the network layer restricts access.
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
