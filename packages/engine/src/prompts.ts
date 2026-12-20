import { readFileSync } from 'node:fs';

// src/ and dist/ both sit next to prompts/.
const PROMPTS_DIR = new URL('../prompts/', import.meta.url);

export type PromptName = 'planning' | 'implementation' | 'verify-fix' | 'review' | 'review-fix';

/** Renders `prompts/<name>.md`, replacing each `{{key}}`. A key without a value throws, so a typo cannot ship an empty prompt. */
export function renderPrompt(name: PromptName, vars: Record<string, string | number>): string {
  const template = readFileSync(new URL(`${name}.md`, PROMPTS_DIR), 'utf8');
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = vars[key];
    if (value === undefined) throw new Error(`prompt ${name} needs {{${key}}}`);
    return String(value);
  });
}
