import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

type TwiggyDb = NeonDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  twiggyPool: Pool | undefined;
  twiggyDb: TwiggyDb | undefined;
};

export function getDb(): TwiggyDb {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not configured.");
  }

  if (!globalForDb.twiggyPool) {
    globalForDb.twiggyPool = new Pool({ connectionString });
  }

  if (!globalForDb.twiggyDb) {
    globalForDb.twiggyDb = drizzle(globalForDb.twiggyPool, { schema });
  }

  return globalForDb.twiggyDb;
}

export const db: TwiggyDb = new Proxy({} as TwiggyDb, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
