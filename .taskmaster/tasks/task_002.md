# Task ID: 2

**Title:** Configure ESLint and Vitest

**Status:** done

**Dependencies:** 1 ✓

**Priority:** high

**Description:** Set up ESLint with TypeScript support and Vitest for testing across the monorepo with appropriate configurations for both engine and web packages.

**Details:**

1. Install eslint@9, @eslint/js, typescript-eslint, eslint-plugin-react-hooks
2. Create eslint.config.js using flat config format
3. Install vitest@3, @vitest/coverage-v8
4. Create vitest.workspace.ts for monorepo test configuration
5. Create packages/engine/vitest.config.ts with node environment
6. Create packages/web/vitest.config.ts with jsdom environment
7. Add test scripts to each package

```typescript
// vitest.workspace.ts
import { defineWorkspace } from 'vitest/config';
export default defineWorkspace(['packages/*']);
```

```javascript
// eslint.config.js
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  { languageOptions: { parserOptions: { projectService: true } } }
);
```

**Test Strategy:**

Run 'pnpm lint' and 'pnpm test' on empty project - both should pass. Add a trivial test file to verify Vitest executes tests.
