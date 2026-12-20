import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** Serves the built web client from `root`. Any other GET outside /api gets index.html, so a deep link or reload opens the app. */
export function registerWeb(app: FastifyInstance, root: string) {
  void app.register(fastifyStatic, { root });
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
    return reply.code(404).send({ error: `Route ${req.method} ${req.url} not found` });
  });
}
