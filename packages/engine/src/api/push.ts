import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { sendNotification } from 'web-push';
import type { Db } from '../db/connection.js';
import { createTaskRepository, type Task } from '../db/repositories/task-repository.js';
import { pushSubscriptions, type TaskStatus } from '../db/schema.js';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends one payload; rejects with `statusCode` 404 or 410 when the browser dropped the subscription (web-push's WebPushError). */
export type SendPush = (target: PushTarget, payload: string) => Promise<unknown>;

export interface Push {
  publicKey: string;
  send: SendPush;
}

/** web-push with the VAPID keys from `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; undefined (push off) when either is missing. */
export function pushFromEnv(env = process.env): Push | undefined {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
  if (!publicKey || !privateKey) return undefined;
  const vapidDetails = { subject: env.VAPID_SUBJECT ?? 'mailto:factory@localhost', publicKey, privateKey };
  return { publicKey, send: (target, payload) => sendNotification(target, payload, { vapidDetails }) };
}

/** The notification for a new status, or undefined when the status needs no attention. */
export function pushMessage(task: Task, status: TaskStatus) {
  const detail = `/#/tasks/${String(task.id)}`;
  if (status === 'awaiting_approval') return { title: 'Plan ready', body: task.title, url: detail };
  if (status === 'review') return { title: 'PR ready', body: task.title, url: task.prUrl ?? detail };
  if (status === 'failed') return { title: 'Task failed', body: task.title, url: detail };
  return undefined;
}

const subscriptionBody = {
  type: 'object',
  required: ['endpoint', 'keys'],
  properties: {
    endpoint: { type: 'string', minLength: 1 },
    keys: {
      type: 'object',
      required: ['p256dh', 'auth'],
      properties: { p256dh: { type: 'string', minLength: 1 }, auth: { type: 'string', minLength: 1 } },
    },
  },
} as const;

/** GET /api/push/key and POST /api/push/subscribe; with `push` set, sends a notification on every task status change (trigger in migration 0006). */
export async function registerPush(app: FastifyInstance, db: Db, push: Push | undefined) {
  app.get('/api/push/key', (_req, reply) =>
    push ? { publicKey: push.publicKey } : reply.code(404).send({ error: 'Push notifications are not configured' }),
  );
  app.post<{ Body: PushTarget }>('/api/push/subscribe', { schema: { body: subscriptionBody } }, async (req, reply) => {
    const { endpoint, keys } = req.body;
    await db
      .insert(pushSubscriptions)
      .values({ endpoint, ...keys })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: keys });
    return reply.code(201).send({});
  });

  if (!push) return;
  const tasks = createTaskRepository(db);
  const notify = async (taskId: number, status: TaskStatus) => {
    const task = await tasks.findById(taskId);
    const message = task && pushMessage(task, status);
    if (!message) return;
    const payload = JSON.stringify(message);
    for (const sub of await db.select().from(pushSubscriptions)) {
      await push.send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload).catch(async (error: unknown) => {
        const code = (error as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
        else app.log.error(error, 'push notification failed');
      });
    }
  };

  const listener = await db.$client.connect();
  // shortcut: no reconnect after the LISTEN connection drops; notifications stop until the server restarts.
  listener.on('error', (error) => { app.log.error(error, 'push LISTEN connection lost'); });
  listener.on('notification', (msg) => {
    const { id, status } = JSON.parse(msg.payload ?? '{}') as { id: number; status: TaskStatus };
    notify(id, status).catch((error: unknown) => { app.log.error(error, 'push notification failed'); });
  });
  await listener.query('LISTEN task_status_changes');
  app.addHook('onClose', () => {
    listener.release(true);
  });
}
