import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { attachmentsDirFromEnv, createAttachmentStore } from '../attachments.js';
import { createDb, DEFAULT_DATABASE_URL } from '../db/connection.js';
import { createJobQueue } from '../jobs/queue.js';
import { pushFromEnv } from './push.js';
import { createServer } from './server.js';
import { registerWeb } from './web.js';

try {
  // The repo root .env; npm --workspace runs this from packages/engine.
  process.loadEnvFile(fileURLToPath(new URL('../../../../.env', import.meta.url)));
} catch {
  // No .env file: settings come from the environment or the defaults.
}

const db = createDb();
// Only sends jobs; the engine worker processes them.
const queue = await createJobQueue(db, process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const { TLS_CERT_FILE: certFile, TLS_KEY_FILE: keyFile } = process.env;
// HTTPS when both files are set, e.g. an mkcert leaf for factory.maclocal.localtest.me.
const https = certFile && keyFile ? { cert: readFileSync(certFile), key: readFileSync(keyFile) } : undefined;
const app = createServer(db, { logger: true, ...(https && { https }) }, pushFromEnv(), queue, createAttachmentStore(attachmentsDirFromEnv()));
registerWeb(app, fileURLToPath(new URL('../../../web/dist', import.meta.url)));
app.addHook('onClose', async () => {
  await queue.stop();
  await db.$client.end();
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
// 127.0.0.1 by default: there is no authentication, the network layer restricts access.
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
