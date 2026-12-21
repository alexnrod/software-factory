# Task ID: 1

**Title:** Initialize pnpm workspace and project structure

**Status:** done

**Dependencies:** None

**Priority:** high

**Description:** Convert the monorepo from pnpm to npm workspaces: update root package.json with "workspaces": ["packages/*"], remove packageManager field, adjust scripts to use npm workspace commands. The packages/engine and packages/web directories already exist with TypeScript in strict mode.

**Details:**

Existing files to modify (uncommitted from first iteration):
- package.json: Remove "packageManager": "pnpm@12.15.0", add "workspaces": ["packages/*"], update scripts
- tsconfig.base.json: Already configured with strict mode (keep as-is)
- .node-version: Already pins Node 22 (keep as-is)
- .npmrc: Already has cache=.npm-cache (keep as-is)
- packages/engine/package.json, packages/engine/tsconfig.json: Already exist (keep as-is)
- packages/web/package.json, packages/web/tsconfig.json: Already exist (keep as-is)
- packages/engine/src/index.ts, packages/web/src/index.ts: Placeholder files (keep as-is)

Changes required:
1. Update root package.json:
   - Remove "packageManager": "pnpm@12.15.0"
   - Add "workspaces": ["packages/*"]
   - Change "typecheck" script to "npm run typecheck --workspaces"
   - Change "db:migrate" script to "npm run db:migrate --workspace=engine"
   - Remove db:up script (not needed for this task)

2. Run npm install to generate package-lock.json

3. Install core dependencies: typescript@5, @types/node@22

```json
// root package.json (target state)
{
  "name": "software-factory",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*"],
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "typecheck": "npm run typecheck --workspaces",
    "lint": "eslint .",
    "test": "vitest run",
    "db:migrate": "npm run db:migrate --workspace=engine"
  }
}
```

**Test Strategy:**

Verify: npm install succeeds and generates package-lock.json, npm run typecheck --workspaces runs without errors on the existing placeholder files, npm ls --workspaces shows both engine and web packages.

## Subtasks

### 1.1. Remove packageManager field from root package.json

**Status:** done  
**Dependencies:** None  

Delete the "packageManager": "pnpm@12.15.0" line from package.json to allow npm to manage the project

**Details:**

Edit /Users/alex/development/git/personal/software-factory/package.json and remove line 5: "packageManager": "pnpm@12.15.0",

### 1.2. Add workspaces field to root package.json

**Status:** done  
**Dependencies:** 1.1  

Add "workspaces": ["packages/*"] to root package.json to enable npm workspace support

**Details:**

Edit /Users/alex/development/git/personal/software-factory/package.json and add "workspaces": ["packages/*"] after the "type": "module" line

### 1.3. Update root scripts for npm workspaces

**Status:** done  
**Dependencies:** 1.2  

Change typecheck and db:migrate scripts to use npm workspace commands instead of pnpm

**Details:**

Edit /Users/alex/development/git/personal/software-factory/package.json scripts:
- Change "typecheck": "pnpm -r typecheck" to "typecheck": "npm run typecheck --workspaces"
- Change "db:migrate": "pnpm --filter engine db:migrate" to "db:migrate": "npm run db:migrate --workspace=engine"

### 1.4. Run npm install and verify workspace setup

**Status:** done  
**Dependencies:** 1.3  

Execute npm install to generate package-lock.json and verify workspaces are configured correctly

**Details:**

Run npm install in the project root. This will:
- Generate package-lock.json
- Create node_modules with workspace symlinks
- Validate the workspace configuration

Then run npm ls --workspaces to verify both engine and web packages are recognized

### 1.5. Install core TypeScript dependencies

**Status:** done  
**Dependencies:** 1.4  

Install typescript@5 and @types/node@22 as dev dependencies in the root workspace

**Details:**

Run: npm install -D typescript@5 @types/node@22

These will be hoisted to the root node_modules and available to all workspace packages
