import { readFileSync } from 'node:fs';
import path from 'node:path';

const PLUGIN = 'ponytail@ponytail';

/** Throws unless the project's committed `.claude/settings.json` enables the ponytail plugin, which every prompt relies on. */
export function assertPonytail(projectDir: string): void {
  const file = path.join(projectDir, '.claude', 'settings.json');
  const fix = `Add "enabledPlugins": { "${PLUGIN}": true } to .claude/settings.json and commit it.`;
  let settings: unknown;
  try {
    settings = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    const reason = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'not found' : `unreadable: ${(err as Error).message}`;
    throw new Error(`ponytail readiness check failed: ${file} ${reason}. ${fix}`);
  }
  const plugins = (settings as { enabledPlugins?: Record<string, unknown> } | null)?.enabledPlugins;
  if (plugins?.[PLUGIN] !== true) {
    throw new Error(`ponytail readiness check failed: ${file} does not enable ${PLUGIN}. ${fix}`);
  }
}
