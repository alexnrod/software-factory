import { createDb } from '../db/connection.js';
import { pushFromEnv } from './push.js';
import { createServer } from './server.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: settings come from the environment or the defaults.
}

const db = createDb();
const app = createServer(db, { logger: true }, pushFromEnv());
app.addHook('onClose', () => db.$client.end());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
// 127.0.0.1 by default: there is no authentication, the network layer restricts access.
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
