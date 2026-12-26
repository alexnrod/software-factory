import Fastify, { type FastifyServerOptions } from 'fastify';
import { readFile } from 'node:fs/promises';
import { type AttachmentOwner, type AttachmentStore, isAttachmentName } from '../attachments.js';
import type { Db } from '../db/connection.js';
import { createApprovalRepository, type Decision } from '../db/repositories/approval-repository.js';
import { createEpicRepository } from '../db/repositories/epic-repository.js';
import { createReviewRepository } from '../db/repositories/review-repository.js';
import { createProjectRepository } from '../db/repositories/project-repository.js';
import { createRunRepository } from '../db/repositories/run-repository.js';
import { createTaskRepository } from '../db/repositories/task-repository.js';
import { taskPriority, taskStatus, type TaskStatus } from '../db/schema.js';
import type { JobQueue } from '../jobs/queue.js';
import { type Push, registerPush } from './push.js';
import { registerEvents } from './sse.js';

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } }, // Postgres integer
} as const;

const text = { type: 'string', minLength: 1 } as const;

const projectBody = {
  type: 'object',
  required: ['name', 'clonePath', 'githubRepo'],
  additionalProperties: false,
  properties: {
    name: text,
    clonePath: text,
    githubRepo: text,
    defaultBranch: text,
    checkCommands: { type: 'array', items: text },
    maxReviewRounds: { type: 'integer', minimum: 1 },
  },
} as const;

const taskBody = {
  type: 'object',
  required: ['projectId', 'title'],
  additionalProperties: false,
  properties: {
    projectId: { type: 'integer', minimum: 1, maximum: 2147483647 },
    title: text,
    description: { type: 'string' },
    priority: { type: 'string', enum: taskPriority.enumValues },
    epicId: { type: 'integer', minimum: 1, maximum: 2147483647 },
  },
} as const;

const taskPatch = {
  type: 'object',
  required: ['epicId'],
  additionalProperties: false,
  properties: { epicId: { type: ['integer', 'null'], minimum: 1, maximum: 2147483647 } },
} as const;

const epicBody = {
  type: 'object',
  required: ['title'],
  additionalProperties: false,
  properties: { title: text, description: { type: 'string' } },
} as const;

const epicPatch = { ...epicBody, required: [], minProperties: 1 } as const;

type Id = { Params: { id: number } };
type File = { Params: { id: number; name: string } };

const fileParams = {
  type: 'object',
  required: ['id', 'name'],
  properties: { id: idParams.properties.id, name: text },
} as const;

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

/** REST API under /api. Unknown body fields are dropped (Fastify's default `removeAdditional`). Errors reply `{ error }` with 400 (invalid input), 404 (unknown id) or 409 (conflict). Without `queue`, start and approve move the task but enqueue nothing. Without `attachments` there are no attachment routes. */
export function createServer(
  db: Db,
  options: FastifyServerOptions = {},
  push?: Push,
  queue?: Pick<JobQueue, 'enqueueRun'>,
  attachments?: AttachmentStore,
) {
  const projects = createProjectRepository(db);
  const tasks = createTaskRepository(db);
  const runs = createRunRepository(db);
  const approvals = createApprovalRepository(db);
  const epics = createEpicRepository(db);
  const reviews = createReviewRepository(db);
  const app = Fastify(options);

  app.setErrorHandler((error: { statusCode?: number; message: string; cause?: unknown }, request, reply) => {
    // Drizzle wraps Postgres errors; 23505 is a unique violation, e.g. a duplicate project name.
    const pg = error.cause as { code?: string; message?: string } | undefined;
    if (pg?.code === '23505') return reply.code(409).send({ error: pg.message });
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).send({ error: error.message });
    request.log.error(error);
    return reply.code(500).send({ error: 'Internal server error' });
  });

  const notFound = (what: string, id: number) => new HttpError(404, `${what} ${String(id)} not found`);
  const assertEpic = async (epicId: number | null | undefined) => {
    if (epicId != null && !(await epics.findById(epicId))) throw new HttpError(400, `Epic ${String(epicId)} not found`);
  };

  app.get('/api/health', async () => ({ api: 'ok', worker: { lastHeartbeatAt: await runs.lastWorkerHeartbeat() } }));
  app.get('/api/epics', () => epics.listWithCounts());
  app.post<{ Body: Parameters<typeof epics.create>[0] }>('/api/epics', { schema: { body: epicBody } }, async (req, reply) =>
    reply.code(201).send(await epics.create(req.body)),
  );
  app.get<Id>('/api/epics/:id', { schema: { params: idParams } }, async (req) => {
    const epic = await epics.describe(req.params.id);
    if (!epic) throw notFound('Epic', req.params.id);
    return epic;
  });
  app.patch<Id & { Body: Parameters<typeof epics.update>[1] }>(
    '/api/epics/:id',
    { schema: { params: idParams, body: epicPatch } },
    async (req) => {
      if (!(await epics.findById(req.params.id))) throw notFound('Epic', req.params.id);
      return epics.update(req.params.id, req.body);
    },
  );

  app.get('/api/projects', () => projects.list());
  app.post<{ Body: Parameters<typeof projects.create>[0] }>('/api/projects', { schema: { body: projectBody } }, async (req, reply) =>
    reply.code(201).send(await projects.create(req.body)),
  );
  app.get<Id>('/api/projects/:id', { schema: { params: idParams } }, async (req) => {
    const project = await projects.findById(req.params.id);
    if (!project) throw notFound('Project', req.params.id);
    return project;
  });

  app.get<{ Querystring: { status?: TaskStatus } }>(
    '/api/tasks',
    { schema: { querystring: { type: 'object', properties: { status: { type: 'string', enum: taskStatus.enumValues } } } } },
    (req) => (req.query.status ? tasks.findByStatus(req.query.status) : tasks.list()),
  );
  app.post<{ Body: Parameters<typeof tasks.create>[0] }>('/api/tasks', { schema: { body: taskBody } }, async (req, reply) => {
    if (!(await projects.findById(req.body.projectId))) throw new HttpError(400, `Project ${String(req.body.projectId)} not found`);
    await assertEpic(req.body.epicId);
    return reply.code(201).send(await tasks.create(req.body));
  });
  app.patch<Id & { Body: { epicId: number | null } }>('/api/tasks/:id', { schema: { params: idParams, body: taskPatch } }, async (req) => {
    await assertEpic(req.body.epicId);
    const task = await tasks.setEpic(req.params.id, req.body.epicId);
    if (!task) throw notFound('Task', req.params.id);
    return task;
  });
  app.get<Id>('/api/tasks/:id', { schema: { params: idParams } }, async (req) => {
    const task = await tasks.findById(req.params.id);
    if (!task) throw notFound('Task', req.params.id);
    const taskRuns = await runs.listByTask(req.params.id);
    const now = Date.now();
    const sum = (f: (r: (typeof taskRuns)[number]) => number) => taskRuns.reduce((total, r) => total + f(r), 0);
    return {
      ...task,
      cost: sum((r) => r.cost ?? 0),
      tokens: sum((r) => r.tokens ?? 0),
      runs: taskRuns.length,
      // A running run counts up to now.
      agentSeconds: Math.round(sum((r) => (r.finishedAt?.getTime() ?? now) - r.startedAt.getTime()) / 1000),
    };
  });
  app.get<Id>('/api/tasks/:id/runs', { schema: { params: idParams } }, (req) => runs.listByTask(req.params.id));
  app.get<Id>('/api/tasks/:id/review-rounds', { schema: { params: idParams } }, async (req) => {
    if (!(await tasks.findById(req.params.id))) throw notFound('Task', req.params.id);
    return reviews.listRoundsWithDecisions(req.params.id);
  });
  app.get<Id>('/api/tasks/:id/approvals', { schema: { params: idParams } }, (req) => approvals.listByTask(req.params.id));

  const decide = (decision: Decision, commentRequired: boolean) =>
    app.post<Id & { Body: { comment?: string } | undefined }>(
      `/api/tasks/:id/${decision}`,
      {
        // The comment is optional on approve, so a client may send no body at all.
        preValidation: (req, _reply, done) => {
          req.body ??= {};
          done();
        },
        schema: {
          params: idParams,
          body: { type: 'object', required: commentRequired ? ['comment'] : [], properties: { comment: text } },
        },
      },
      async (req, reply) => {
        if (!(await tasks.findById(req.params.id))) throw notFound('Task', req.params.id);
        // Any failure here means the task is not awaiting approval (or moved since the lookup).
        const result = await approvals.decide(req.params.id, decision, req.body?.comment).catch((error: unknown) => {
          throw new HttpError(409, error instanceof Error ? error.message : String(error));
        });
        // shortcut: a failed enqueue leaves the task in implementing with no job and no run; move it back by hand. Upgrade: enqueue in the same transaction as the status change.
        if (decision === 'approve') await queue?.enqueueRun(result.task.id, 'implementing');
        return reply.code(201).send(result);
      },
    );
  decide('approve', false);
  decide('reject', true);

  // Retry puts a failed task back in the backlog, the only way out of failed.
  app.post<Id>('/api/tasks/:id/retry', { schema: { params: idParams } }, async (req) => {
    if (!(await tasks.findById(req.params.id))) throw notFound('Task', req.params.id);
    return tasks.updateStatus(req.params.id, 'backlog', 'failed').catch((error: unknown) => {
      throw new HttpError(409, error instanceof Error ? error.message : String(error));
    });
  });

  app.post<Id>('/api/tasks/:id/start', { schema: { params: idParams } }, async (req) => {
    if (!(await tasks.findById(req.params.id))) throw notFound('Task', req.params.id);
    const task = await tasks.updateStatus(req.params.id, 'planning', 'backlog').catch((error: unknown) => {
      throw new HttpError(409, error instanceof Error ? error.message : String(error));
    });
    // shortcut: a failed enqueue leaves the task in planning with no job and no run; move it back by hand. Upgrade: enqueue in the same transaction as the status change.
    await queue?.enqueueRun(task.id, 'planning');
    return task;
  });

  app.get<Id>('/api/runs/:id', { schema: { params: idParams } }, async (req) => {
    const run = await runs.findById(req.params.id);
    if (!run) throw notFound('Run', req.params.id);
    return run;
  });
  if (attachments) {
    // Uploads send the file itself as the body.
    app.addContentTypeParser('text/html', { parseAs: 'buffer', bodyLimit: MAX_ATTACHMENT_BYTES }, (_req, body, done) => {
      done(null, body);
    });
    const owners = { task: tasks, epic: epics } satisfies Record<AttachmentOwner, { findById(id: number): Promise<unknown> }>;
    for (const owner of ['task', 'epic'] as const) {
      const base = `/api/${owner}s/:id/attachments`;
      const label = owner === 'task' ? 'Task' : 'Epic';
      const assertOwner = async (id: number) => {
        if (!(await owners[owner].findById(id))) throw notFound(label, id);
      };
      const assertName = (name: string) => {
        if (!isAttachmentName(name)) throw new HttpError(400, `Invalid file name ${name}: use letters, digits, spaces, . - _ ( ) and end in .html`);
      };
      app.get<Id>(base, { schema: { params: idParams } }, async (req) => {
        await assertOwner(req.params.id);
        return attachments.list(owner, req.params.id);
      });
      app.put<File & { Body: Buffer }>(`${base}/:name`, { schema: { params: fileParams } }, async (req, reply) => {
        assertName(req.params.name);
        await assertOwner(req.params.id);
        if (!Buffer.isBuffer(req.body)) throw new HttpError(415, 'Send the file as text/html');
        await attachments.save(owner, req.params.id, req.params.name, req.body);
        return reply.code(201).send(await attachments.list(owner, req.params.id));
      });
      app.get<File>(`${base}/:name`, { schema: { params: fileParams } }, async (req, reply) => {
        assertName(req.params.name);
        const content = await readFile(attachments.file(owner, req.params.id, req.params.name)).catch(() => {
          throw new HttpError(404, `Attachment ${req.params.name} not found`);
        });
        // The sandbox gives the page its own origin, so its scripts cannot call this API.
        return reply
          .header('Content-Security-Policy', 'sandbox allow-scripts allow-popups allow-forms allow-modals')
          .type('text/html; charset=utf-8')
          .send(content);
      });
      app.delete<File>(`${base}/:name`, { schema: { params: fileParams } }, async (req, reply) => {
        assertName(req.params.name);
        if (!(await attachments.remove(owner, req.params.id, req.params.name))) throw new HttpError(404, `Attachment ${req.params.name} not found`);
        return reply.code(204).send();
      });
    }
  }

  void app.register((instance) => registerEvents(instance, db.$client));
  void app.register((instance) => registerPush(instance, db, push));

  app.get<Id>('/api/runs/:id/events', { schema: { params: idParams } }, (req) => runs.listEvents(req.params.id));

  return app;
}
