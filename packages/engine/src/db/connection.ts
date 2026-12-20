import { drizzle } from 'drizzle-orm/node-postgres';

export const DEFAULT_DATABASE_URL = 'postgres://factory:factory@127.0.0.1:54329/factory';

export function createDb(url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL) {
  return drizzle(url);
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
