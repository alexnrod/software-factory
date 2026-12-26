import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { attachmentsDirFromEnv, createAttachmentStore, isAttachmentName, withAttachments } from './attachments.js';

let root = '';
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});
const store = () => {
  root = mkdtempSync(path.join(tmpdir(), 'attachments-'));
  return createAttachmentStore(root);
};

describe('attachment store', () => {
  it('saves, lists, replaces and removes files', async () => {
    const s = store();
    await s.save('task', 1, 'b.html', Buffer.from('<p>b</p>'));
    await s.save('task', 1, 'a.html', Buffer.from('<p>a</p>'));
    await s.save('task', 1, 'a.html', Buffer.from('<p>longer</p>'));
    const list = await s.list('task', 1);
    expect(list.map((f) => [f.name, f.size])).toEqual([['a.html', 13], ['b.html', 8]]);
    expect(await s.remove('task', 1, 'a.html')).toBe(true);
    expect(await s.remove('task', 1, 'a.html')).toBe(false);
    expect(await s.list('task', 2)).toEqual([]);
  });

  it('returns the task files, then the epic files', async () => {
    const s = store();
    await s.save('task', 3, 'screen.html', Buffer.from('x'));
    await s.save('epic', 7, 'system.html', Buffer.from('y'));
    expect(await s.forTask({ id: 3, epicId: 7 })).toEqual([path.join(root, 'task/3/screen.html'), path.join(root, 'epic/7/system.html')]);
    expect(await s.forTask({ id: 3, epicId: null })).toEqual([path.join(root, 'task/3/screen.html')]);
  });

  it('refuses names that are not one .html segment', async () => {
    const s = store();
    for (const name of ['../x.html', 'a/b.html', 'x.js', '.hidden.html', 'a..html']) expect(isAttachmentName(name)).toBe(false);
    expect(isAttachmentName('Claude Design (v2).htm')).toBe(true);
    await expect(s.save('task', 1, '../x.html', Buffer.from(''))).rejects.toThrow('invalid attachment name');
  });

  it('defaults to ~/.local/share and expands ~', () => {
    expect(attachmentsDirFromEnv({})).toBe(path.join(homedir(), '.local/share/software-factory/attachments'));
    expect(attachmentsDirFromEnv({ ATTACHMENTS_DIR: '~/a' })).toBe(path.join(homedir(), 'a'));
  });
});

describe('withAttachments', () => {
  it('lists the files after the prompt', () => {
    expect(withAttachments('Do it', [])).toBe('Do it');
    expect(withAttachments('Do it', ['/a/x.html'])).toContain('## Attachments');
    expect(withAttachments('Do it', ['/a/x.html'])).toContain('- /a/x.html');
  });
});
