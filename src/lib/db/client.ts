import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Lazy DB client so `next build` does not require a live DATABASE_URL.
 * At runtime, DATABASE_URL must be set.
 * Kept on globalThis so route bundles and dev reloads share one pool.
 */
const store = globalThis as typeof globalThis & {
  __noesisDb?: ReturnType<typeof drizzle<typeof schema>>;
};

export function getDb() {
  if (store.__noesisDb) return store.__noesisDb;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required at runtime");
  }
  const sql = postgres(url, { max: 10 });
  store.__noesisDb = drizzle(sql, { schema });
  return store.__noesisDb;
}

export type Db = ReturnType<typeof getDb>;
