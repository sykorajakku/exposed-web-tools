import "server-only";

import { Pool, type PoolClient } from "pg";

const globalDb = globalThis as typeof globalThis & { rosterPool?: Pool; rosterSchema?: Promise<void> };

function pool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || connectionString.startsWith("@Microsoft.KeyVault(")) {
    throw new Error("Missing or unresolved DATABASE_URL configuration");
  }
  globalDb.rosterPool ??= new Pool({ connectionString, max: 10 });
  return globalDb.rosterPool;
}

async function initialize() {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(58412903)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS rosters (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        region text NOT NULL CHECK (region IN ('us', 'eu', 'kr', 'tw')),
        owner_id text NOT NULL,
        invite_token text UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS roster_members (
        roster_id uuid NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
        user_id text NOT NULL,
        battle_tag text NOT NULL,
        characters jsonb NOT NULL DEFAULT '[]'::jsonb,
        joined_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (roster_id, user_id)
      );
    `);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function database() {
  globalDb.rosterSchema ??= initialize().catch((error: unknown) => {
    globalDb.rosterSchema = undefined;
    throw error;
  });
  await globalDb.rosterSchema;
  return pool();
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await database()).connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
