import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertPonytail } from './ponytail-check.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ponytail-check-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const settings = (content: string) => {
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude', 'settings.json'), content);
};

describe('assertPonytail', () => {
  it('passes when the plugin is enabled', () => {
    settings('{"enabledPlugins": {"ponytail@ponytail": true}}');
    expect(() => { assertPonytail(dir); }).not.toThrow();
  });

  it.each([
    ['disabled', '{"enabledPlugins": {"ponytail@ponytail": false}}', 'does not enable ponytail@ponytail'],
    ['missing from enabledPlugins', '{"enabledPlugins": {}}', 'does not enable ponytail@ponytail'],
    ['without enabledPlugins', '{}', 'does not enable ponytail@ponytail'],
    ['null settings', 'null', 'does not enable ponytail@ponytail'],
    ['invalid JSON', '{', 'unreadable'],
  ])('fails with %s', (_, content, reason) => {
    settings(content);
    expect(() => { assertPonytail(dir); }).toThrow(reason);
    expect(() => { assertPonytail(dir); }).toThrow('Add "enabledPlugins": { "ponytail@ponytail": true }');
  });

  it('fails with the path when settings.json is missing', () => {
    expect(() => { assertPonytail(dir); }).toThrow(`${path.join(dir, '.claude', 'settings.json')} not found`);
  });
});
