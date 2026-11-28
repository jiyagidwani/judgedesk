import { Pool, type PoolClient, type QueryResultRow } from "pg";

const g = globalThis as unknown as { __pool?: Pool };

function createPool(): Pool {
  const raw =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING;
  if (!raw) {
    throw new Error(
      "No database configured. Set DATABASE_URL to your Postgres connection string."
    );
  }
  const url = new URL(raw);
  url.searchParams.delete("supa"); // extra param added by some Supabase integrations
  const isLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
  return new Pool({
    connectionString: url.toString(),
    max: 3,
    ssl: isLocal || url.searchParams.has("sslmode") ? undefined : true,
  });
}

export function pool(): Pool {
  if (!g.__pool) g.__pool = createPool();
  return g.__pool;
}

export async function query<T extends QueryResultRow = any>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const res = await pool().query<T>(text, params as any[]);
  return res.rows;
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
