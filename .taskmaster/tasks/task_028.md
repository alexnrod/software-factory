# Task ID: 28

**Title:** Create prompt templates and ponytail readiness check

**Status:** done

**Dependencies:** 1 ✓, 2 ✓

**Priority:** high

**Description:** Create Markdown prompt templates in packages/engine/prompts/ for planning, implementation, verify-fix, review, and review-fix agent runs. Implement a readiness check that fails projects lacking the ponytail@ponytail plugin in Claude Code settings, with unit tests for template rendering and the readiness check.

**Details:**

1. Create the prompts directory structure:
   - packages/engine/prompts/planning.md
   - packages/engine/prompts/implementation.md
   - packages/engine/prompts/verify-fix.md
   - packages/engine/prompts/review.md
   - packages/engine/prompts/review-fix.md

2. Create packages/engine/prompts/planning.md:
```markdown
# Planning Stage

Apply the **ponytail** skill at level **full** throughout this planning session.

## Task

**Title:** {{title}}
**Description:** {{description}}
{{#if priority}}**Priority:** {{priority}}{{/if}}

## Instructions

1. Analyze the codebase to understand the current architecture
2. Identify files that will be created or modified
3. Propose a step-by-step implementation plan
4. Assess potential risks or blockers
5. Determine readiness: Ready | Needs clarification | Blocked

## Output Format

Provide your analysis as JSON:

```json
{
  "plan": "Step-by-step implementation plan",
  "files": ["list", "of", "affected", "files"],
  "risks": ["potential", "risks"],
  "readiness": "ready | needs_clarification | blocked",
  "notes": "Any additional context or concerns"
}
```
```

3. Create packages/engine/prompts/implementation.md:
```markdown
# Implementation Stage

Apply the **ponytail** skill at level **full** throughout this implementation.

## Task

**Title:** {{title}}
**Description:** {{description}}

## Approved Plan

{{plan}}

## Instructions

Implement the task following the approved plan. Remember:
- Make the smallest complete change
- No unrequested abstractions
- Write tests for non-trivial logic
- Commit when the implementation is complete

The project's check commands will run after you finish. If they fail, you'll receive the output and can fix it.
```

4. Create packages/engine/prompts/verify-fix.md:
```markdown
# Verify Fix

Apply the **ponytail** skill at level **full** while fixing these issues.

## Check Output

The following checks failed:

```
{{checkOutput}}
```

## Instructions

1. Analyze the error output
2. Identify the root cause
3. Fix the issue in the relevant files
4. Do not introduce new features or refactorings
5. Commit your fix when done

This is attempt {{attempt}} of {{maxAttempts}}.
```

5. Create packages/engine/prompts/review.md (for ponytail-review rounds):
```markdown
# Code Review

Apply the **ponytail-review** skill to review this pull request.

## Task Context

**Title:** {{title}}
**Description:** {{description}}

## Previous Decisions

The following findings were previously judged as false positives or intended behavior. Do not raise these again:

{{#if previousDecisions}}
{{#each previousDecisions}}
- **{{filePath}}:{{line}}**: {{reason}}
{{/each}}
{{else}}
None
{{/if}}

## Instructions

1. Review all changed files in this PR
2. Post ONE GitHub review with event COMMENT
3. For each finding, use this format in the comment body:

**ponytail-review (round {{round}}): <Must fix|Should fix|Nice to have>**

<your finding description>

Focus on:
- Correctness issues
- Security vulnerabilities
- Missing error handling
- Test coverage gaps
- Code clarity problems

Do not comment on:
- Style preferences already handled by linters
- Findings listed in Previous Decisions above
```

6. Create packages/engine/prompts/review-fix.md:
```markdown
# Review Fix

Apply the **ponytail** skill at level **full** while addressing review findings.

## Findings to Address

{{#each findings}}
### {{path}}:{{line}}

**Severity:** {{severity}}
**Comment:** {{comment}}
**Thread ID:** {{threadId}}

{{/each}}

## Instructions

For each finding above:

1. **Judge** whether it is:
   - `real_issue`: A legitimate problem that should be fixed
   - `false_positive`: The reviewer misunderstood the code
   - `intended`: The behavior is intentional and correct

2. **Act** based on your judgment:
   - For `real_issue`: Fix the code, then reply acknowledging the fix
   - For `false_positive` or `intended`: Reply explaining why no change is needed

3. **Resolve** each thread after replying

After addressing all findings:
1. Run the project checks
2. Commit any fixes with message: "fix: address review round {{round}} findings"
3. Push to the branch

## Output Format

For each finding, output:

```json
{
  "findingId": "...",
  "path": "...",
  "line": ...,
  "judgment": "real_issue | false_positive | intended",
  "reason": "Explanation of your judgment",
  "fixed": true | false,
  "reply": "Your reply to the reviewer"
}
```
```

7. Create packages/engine/src/prompts/template-renderer.ts:
```typescript
// Simple Mustache-style template renderer
export interface TemplateContext {
  [key: string]: string | number | boolean | TemplateContext | TemplateContext[] | undefined;
}

export function renderTemplate(template: string, context: TemplateContext): string {
  let result = template;

  // Handle {{#if variable}}...{{/if}} blocks
  result = result.replace(
    /\{\{#if\s+(\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_, key, content) => (context[key] ? content : '')
  );

  // Handle {{#each array}}...{{/each}} blocks
  result = result.replace(
    /\{\{#each\s+(\w+)\}\}([\s\S]*?)\{\{\/each\}\}/g,
    (_, key, content) => {
      const items = context[key];
      if (!Array.isArray(items)) return '';
      return items.map(item => renderTemplate(content, item as TemplateContext)).join('');
    }
  );

  // Handle {{variable}} substitutions
  result = result.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = context[key];
    return value !== undefined ? String(value) : '';
  });

  return result;
}
```

8. Create packages/engine/src/prompts/prompt-loader.ts:
```typescript
import { readFile } from 'fs/promises';
import path from 'path';
import { renderTemplate, TemplateContext } from './template-renderer.js';

export type PromptType = 'planning' | 'implementation' | 'verify-fix' | 'review' | 'review-fix';

const PROMPTS_DIR = path.join(__dirname, '../../prompts');

export async function loadPrompt(type: PromptType, context: TemplateContext): Promise<string> {
  const templatePath = path.join(PROMPTS_DIR, `${type}.md`);
  const template = await readFile(templatePath, 'utf-8');
  return renderTemplate(template, context);
}

export async function loadRawPrompt(type: PromptType): Promise<string> {
  const templatePath = path.join(PROMPTS_DIR, `${type}.md`);
  return readFile(templatePath, 'utf-8');
}
```

9. Create packages/engine/src/readiness/ponytail-check.ts:
```typescript
import { readFile } from 'fs/promises';
import path from 'path';

export interface PonytailReadinessResult {
  ready: boolean;
  message: string;
}

export interface ClaudeSettings {
  enabledPlugins?: Record<string, boolean>;
}

const REQUIRED_PLUGIN = 'ponytail@ponytail';

export async function checkPonytailReadiness(projectPath: string): Promise<PonytailReadinessResult> {
  const settingsPath = path.join(projectPath, '.claude', 'settings.json');

  let settings: ClaudeSettings;
  try {
    const content = await readFile(settingsPath, 'utf-8');
    settings = JSON.parse(content) as ClaudeSettings;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {
        ready: false,
        message: `Ponytail readiness check failed: .claude/settings.json not found in ${projectPath}. Create the file and enable the ponytail@ponytail plugin.`,
      };
    }
    return {
      ready: false,
      message: `Ponytail readiness check failed: Could not parse .claude/settings.json: ${(error as Error).message}`,
    };
  }

  const pluginEnabled = settings.enabledPlugins?.[REQUIRED_PLUGIN] === true;

  if (!pluginEnabled) {
    return {
      ready: false,
      message: `Ponytail readiness check failed: The ${REQUIRED_PLUGIN} plugin is not enabled in ${projectPath}/.claude/settings.json. Add "enabledPlugins": { "${REQUIRED_PLUGIN}": true } to enable it.`,
    };
  }

  return {
    ready: true,
    message: 'Ponytail plugin is enabled',
  };
}
```

10. Create packages/engine/src/__tests__/prompts/template-renderer.test.ts:
```typescript
import { describe, it, expect } from 'vitest';
import { renderTemplate } from '../../prompts/template-renderer.js';

describe('renderTemplate', () => {
  it('substitutes simple variables', () => {
    const template = 'Hello, {{name}}!';
    expect(renderTemplate(template, { name: 'World' })).toBe('Hello, World!');
  });

  it('handles missing variables as empty string', () => {
    const template = 'Value: {{missing}}';
    expect(renderTemplate(template, {})).toBe('Value: ');
  });

  it('renders if blocks when condition is truthy', () => {
    const template = '{{#if show}}Visible{{/if}}';
    expect(renderTemplate(template, { show: true })).toBe('Visible');
    expect(renderTemplate(template, { show: 'yes' })).toBe('Visible');
  });

  it('hides if blocks when condition is falsy', () => {
    const template = '{{#if show}}Hidden{{/if}}';
    expect(renderTemplate(template, { show: false })).toBe('');
    expect(renderTemplate(template, { show: '' })).toBe('');
    expect(renderTemplate(template, {})).toBe('');
  });

  it('renders each blocks for arrays', () => {
    const template = '{{#each items}}- {{name}}\n{{/each}}';
    const context = { items: [{ name: 'A' }, { name: 'B' }] };
    expect(renderTemplate(template, context)).toBe('- A\n- B\n');
  });

  it('handles empty arrays in each blocks', () => {
    const template = '{{#each items}}Item{{/each}}';
    expect(renderTemplate(template, { items: [] })).toBe('');
  });

  it('handles non-array values in each blocks', () => {
    const template = '{{#each items}}Item{{/each}}';
    expect(renderTemplate(template, { items: 'not-array' })).toBe('');
    expect(renderTemplate(template, {})).toBe('');
  });

  it('renders nested content correctly', () => {
    const template = `
# {{title}}
{{#if description}}
Description: {{description}}
{{/if}}
{{#each steps}}
- Step {{number}}: {{text}}
{{/each}}
`;
    const context = {
      title: 'Test',
      description: 'A test',
      steps: [
        { number: 1, text: 'First' },
        { number: 2, text: 'Second' },
      ],
    };
    const result = renderTemplate(template, context);
    expect(result).toContain('# Test');
    expect(result).toContain('Description: A test');
    expect(result).toContain('- Step 1: First');
    expect(result).toContain('- Step 2: Second');
  });
});
```

11. Create packages/engine/src/__tests__/prompts/prompt-loader.test.ts:
```typescript
import { describe, it, expect } from 'vitest';
import { loadPrompt, loadRawPrompt } from '../../prompts/prompt-loader.js';

describe('loadPrompt', () => {
  it('loads and renders planning template', async () => {
    const result = await loadPrompt('planning', {
      title: 'Add login feature',
      description: 'Implement user authentication',
      priority: 'high',
    });

    expect(result).toContain('Apply the **ponytail** skill');
    expect(result).toContain('**Title:** Add login feature');
    expect(result).toContain('**Description:** Implement user authentication');
    expect(result).toContain('**Priority:** high');
  });

  it('loads and renders implementation template', async () => {
    const result = await loadPrompt('implementation', {
      title: 'Add login feature',
      description: 'Implement user authentication',
      plan: '1. Create login form\n2. Add validation',
    });

    expect(result).toContain('Apply the **ponytail** skill');
    expect(result).toContain('**Title:** Add login feature');
    expect(result).toContain('1. Create login form');
  });

  it('loads and renders verify-fix template', async () => {
    const result = await loadPrompt('verify-fix', {
      checkOutput: 'Error: test failed\nat line 42',
      attempt: 2,
      maxAttempts: 3,
    });

    expect(result).toContain('Apply the **ponytail** skill');
    expect(result).toContain('Error: test failed');
    expect(result).toContain('attempt 2 of 3');
  });

  it('loads and renders review template with previous decisions', async () => {
    const result = await loadPrompt('review', {
      title: 'Add login feature',
      description: 'Implement user authentication',
      round: 2,
      previousDecisions: [
        { filePath: 'src/auth.ts', line: 10, reason: 'Intentional null check' },
      ],
    });

    expect(result).toContain('Apply the **ponytail-review** skill');
    expect(result).toContain('round 2');
    expect(result).toContain('src/auth.ts:10');
    expect(result).toContain('Intentional null check');
  });

  it('loads and renders review template without previous decisions', async () => {
    const result = await loadPrompt('review', {
      title: 'Add feature',
      description: 'Description',
      round: 1,
    });

    expect(result).toContain('None');
  });

  it('loads and renders review-fix template', async () => {
    const result = await loadPrompt('review-fix', {
      round: 1,
      findings: [
        { path: 'src/index.ts', line: 5, severity: 'Must fix', comment: 'Missing null check', threadId: 'thread-1' },
      ],
    });

    expect(result).toContain('Apply the **ponytail** skill');
    expect(result).toContain('src/index.ts:5');
    expect(result).toContain('Must fix');
    expect(result).toContain('Missing null check');
  });
});

describe('loadRawPrompt', () => {
  it('loads raw template without rendering', async () => {
    const result = await loadRawPrompt('planning');
    expect(result).toContain('{{title}}');
    expect(result).toContain('{{description}}');
  });
});
```

12. Create packages/engine/src/__tests__/readiness/ponytail-check.test.ts:
```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, writeFile, rm } from 'fs/promises';
import path from 'path';
import { checkPonytailReadiness } from '../../readiness/ponytail-check.js';

describe('checkPonytailReadiness', () => {
  const tempDir = path.join(__dirname, 'temp-project');
  const claudeDir = path.join(tempDir, '.claude');
  const settingsPath = path.join(claudeDir, 'settings.json');

  beforeEach(async () => {
    await mkdir(claudeDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('returns ready when ponytail plugin is enabled', async () => {
    await writeFile(settingsPath, JSON.stringify({
      enabledPlugins: { 'ponytail@ponytail': true },
    }));

    const result = await checkPonytailReadiness(tempDir);

    expect(result.ready).toBe(true);
    expect(result.message).toBe('Ponytail plugin is enabled');
  });

  it('returns not ready when ponytail plugin is disabled', async () => {
    await writeFile(settingsPath, JSON.stringify({
      enabledPlugins: { 'ponytail@ponytail': false },
    }));

    const result = await checkPonytailReadiness(tempDir);

    expect(result.ready).toBe(false);
    expect(result.message).toContain('ponytail@ponytail plugin is not enabled');
    expect(result.message).toContain('enabledPlugins');
  });

  it('returns not ready when enabledPlugins section is missing', async () => {
    await writeFile(settingsPath, JSON.stringify({
      permissions: { deny: [] },
    }));

    const result = await checkPonytailReadiness(tempDir);

    expect(result.ready).toBe(false);
    expect(result.message).toContain('ponytail@ponytail plugin is not enabled');
  });

  it('returns not ready when settings.json does not exist', async () => {
    await rm(claudeDir, { recursive: true });

    const result = await checkPonytailReadiness(tempDir);

    expect(result.ready).toBe(false);
    expect(result.message).toContain('.claude/settings.json not found');
    expect(result.message).toContain(tempDir);
  });

  it('returns not ready when settings.json is invalid JSON', async () => {
    await writeFile(settingsPath, 'not valid json');

    const result = await checkPonytailReadiness(tempDir);

    expect(result.ready).toBe(false);
    expect(result.message).toContain('Could not parse');
  });

  it('returns not ready when ponytail plugin key is missing', async () => {
    await writeFile(settingsPath, JSON.stringify({
      enabledPlugins: { 'other-plugin@other': true },
    }));

    const result = await checkPonytailReadiness(tempDir);

    expect(result.ready).toBe(false);
    expect(result.message).toContain('ponytail@ponytail plugin is not enabled');
  });

  it('provides actionable error message for missing plugin', async () => {
    await writeFile(settingsPath, JSON.stringify({}));

    const result = await checkPonytailReadiness(tempDir);

    expect(result.message).toContain('"enabledPlugins": { "ponytail@ponytail": true }');
  });
});
```

13. Export from packages/engine/src/index.ts (or create barrel file):
```typescript
export { renderTemplate, type TemplateContext } from './prompts/template-renderer.js';
export { loadPrompt, loadRawPrompt, type PromptType } from './prompts/prompt-loader.js';
export { checkPonytailReadiness, type PonytailReadinessResult, type ClaudeSettings } from './readiness/ponytail-check.js';
```

File structure after implementation:
```
packages/engine/
├── prompts/
│   ├── planning.md
│   ├── implementation.md
│   ├── verify-fix.md
│   ├── review.md
│   └── review-fix.md
├── src/
│   ├── prompts/
│   │   ├── template-renderer.ts
│   │   └── prompt-loader.ts
│   ├── readiness/
│   │   └── ponytail-check.ts
│   ├── __tests__/
│   │   ├── prompts/
│   │   │   ├── template-renderer.test.ts
│   │   │   └── prompt-loader.test.ts
│   │   └── readiness/
│   │       └── ponytail-check.test.ts
│   └── index.ts
```

**Test Strategy:**

1. Unit tests for template-renderer.ts:
   - Simple variable substitution: `{{name}}` renders to value
   - Missing variables render as empty string
   - `{{#if condition}}` blocks show when truthy, hide when falsy
   - `{{#each array}}` blocks iterate over arrays
   - Empty arrays produce no output
   - Non-array values in each blocks produce no output
   - Nested templates with multiple directives render correctly

2. Unit tests for prompt-loader.ts:
   - loadPrompt('planning', context) returns rendered planning template with ponytail skill instruction
   - loadPrompt('implementation', context) returns rendered implementation template
   - loadPrompt('verify-fix', context) returns rendered template with attempt counter
   - loadPrompt('review', context) returns rendered template with ponytail-review skill instruction
   - loadPrompt('review-fix', context) returns rendered template with findings
   - loadRawPrompt returns template with {{placeholders}} intact
   - All templates contain correct skill application instructions

3. Unit tests for ponytail-check.ts:
   - Project with `"enabledPlugins": { "ponytail@ponytail": true }` → ready: true
   - Project with `"enabledPlugins": { "ponytail@ponytail": false }` → ready: false with clear message
   - Project with no enabledPlugins section → ready: false
   - Project with no .claude/settings.json → ready: false with path in message
   - Project with invalid JSON in settings.json → ready: false with parse error
   - Error messages include actionable fix instructions

4. Integration verification:
   - Run `pnpm test` in packages/engine to execute all tests
   - Verify all 5 prompt template files exist and are valid Markdown
   - Verify ponytail skill name appears in planning, implementation, verify-fix, review-fix templates
   - Verify ponytail-review skill name appears in review template

Run with: `pnpm test --filter engine -- prompts readiness`
