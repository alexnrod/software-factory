import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

/** GET /api/events: Server-Sent Events, one `data:` line per change to tasks, runs or run_events (trigger in migration 0004). */
export async function registerEvents(app: FastifyInstance, pool: Pool) {
  const clients = new Set<ServerResponse>();
  const listener = await pool.connect();
  let listening = true;
  listener.on('notification', (msg) => {
    for (const client of clients) client.write(`data: ${msg.payload ?? ''}\n\n`);
  });
  // shortcut: no reconnect after the LISTEN connection drops; clients get 503 until the server restarts.
  listener.on('error', (error) => {
    listening = false;
    app.log.error(error, 'LISTEN connection lost');
    for (const client of clients) client.end();
  });
  await listener.query('LISTEN factory_changes');

  app.get('/api/events', (req, reply) => {
    if (!listening) return reply.code(503).send({ error: 'Event stream unavailable' });
    reply.hijack();
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    reply.raw.write(': connected\n\n');
    clients.add(reply.raw);
    req.raw.on('close', () => clients.delete(reply.raw));
  });

  // Open streams would keep app.close() waiting, so end them before the server closes.
  app.addHook('preClose', (done) => {
    for (const client of clients) client.end();
    done();
  });
  app.addHook('onClose', () => {
    listener.release(true); // destroy: a pooled client would keep LISTENing
  });
}
