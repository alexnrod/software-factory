import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export type AttachmentOwner = 'task' | 'epic';
export type AttachmentStore = ReturnType<typeof createAttachmentStore>;

export interface Attachment {
  name: string;
  size: number;
  addedAt: string;
}

// One path segment ending in .html or .htm, so a name can never leave the owner's folder.
const NAME = /^[\w][\w .()-]{0,199}\.html?$/i;

export const isAttachmentName = (name: string) => NAME.test(name) && !name.includes('..');

/** ATTACHMENTS_DIR, default `~/.local/share/software-factory/attachments`. */
export function attachmentsDirFromEnv(env = process.env) {
  const dir = env.ATTACHMENTS_DIR || '~/.local/share/software-factory/attachments';
  return dir === '~' || dir.startsWith('~/') ? path.join(homedir(), dir.slice(1)) : dir;
}

/** HTML files on disk under `<root>/<task|epic>/<id>/<name>`. The folder is the record: no table. */
export function createAttachmentStore(root: string) {
  const dir = (owner: AttachmentOwner, id: number) => path.join(root, owner, String(id));
  const file = (owner: AttachmentOwner, id: number, name: string) => {
    if (!isAttachmentName(name)) throw new Error(`invalid attachment name: ${name}`);
    return path.join(dir(owner, id), name);
  };

  return {
    dir,
    file,

    async list(owner: AttachmentOwner, id: number): Promise<Attachment[]> {
      const names = await readdir(dir(owner, id)).catch(() => []);
      const files = await Promise.all(
        names.filter(isAttachmentName).map(async (name) => {
          const s = await stat(path.join(dir(owner, id), name));
          return { name, size: s.size, addedAt: s.mtime.toISOString() };
        }),
      );
      return files.sort((a, b) => a.name.localeCompare(b.name));
    },

    /** Writes or replaces the file. */
    async save(owner: AttachmentOwner, id: number, name: string, content: Buffer) {
      const target = file(owner, id, name);
      await mkdir(dir(owner, id), { recursive: true });
      await writeFile(target, content);
    },

    async remove(owner: AttachmentOwner, id: number, name: string): Promise<boolean> {
      const target = file(owner, id, name);
      const exists = await stat(target).then(
        () => true,
        () => false,
      );
      if (exists) await rm(target);
      return exists;
    },

    /** Absolute paths of the task's files and its epic's files, for the agent prompt. */
    async forTask(task: { id: number; epicId: number | null }): Promise<string[]> {
      const own = (await this.list('task', task.id)).map((a) => file('task', task.id, a.name));
      const epicId = task.epicId;
      const fromEpic = epicId == null ? [] : (await this.list('epic', epicId)).map((a) => file('epic', epicId, a.name));
      return [...own, ...fromEpic];
    },
  };
}

/** Appends the attachment list to an agent prompt; no files leaves the prompt unchanged. */
export function withAttachments(prompt: string, files: string[]) {
  if (files.length === 0) return prompt;
  return `${prompt}\n\n## Attachments\n\nThe human attached these HTML files. Read each one before you start; a design file shows the intended result.\n\n${files.map((f) => `- ${f}`).join('\n')}\n`;
}
