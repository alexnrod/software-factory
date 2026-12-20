#!/usr/bin/env node
import { createDb } from '../db/connection.js';
import { createProgram } from './program.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: DATABASE_URL comes from the environment or the default.
}

const db = createDb();
try {
  await createProgram(db, (text) => {
    console.log(text);
  }).parseAsync();
} catch (error) {
  // Drizzle wraps Postgres errors ("Failed query: ..."); the cause says why, e.g. a duplicate project name.
  console.error(error instanceof Error && error.cause instanceof Error ? error.cause.message : error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
