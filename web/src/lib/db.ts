import "server-only";

import { ManagedIdentityCredential } from "@azure/identity";
import { Pool, type PoolClient } from "pg";

const globalDb = globalThis as typeof globalThis & { rosterPool?: Pool; rosterSchema?: Promise<void> };
const postgresScope = "https://ossrdbms-aad.database.windows.net/.default";

function requiredSetting(name: string): string {
  const value = process.env[name];
  if (!value || value.startsWith("@Microsoft.KeyVault(")) {
    throw new Error(`Missing or unresolved ${name} configuration`);
  }
  return value;
}

function pool() {
  if (globalDb.rosterPool) return globalDb.rosterPool;
  const auth = process.env.DATABASE_AUTH;
  if (auth === "managed-identity") {
    const host = requiredSetting("DATABASE_HOST");
    const database = requiredSetting("DATABASE_NAME");
    const user = requiredSetting("DATABASE_USER");
    const credential = new ManagedIdentityCredential();
    globalDb.rosterPool = new Pool({
      host,
      database,
      user,
      port: 5432,
      ssl: { rejectUnauthorized: true },
      max: 10,
      password: async () => {
        const token = await credential.getToken(postgresScope);
        if (!token?.token) throw new Error("Managed identity did not return a PostgreSQL access token");
        return token.token;
      },
    });
  } else if (!auth || auth === "connection-string") {
    globalDb.rosterPool = new Pool({ connectionString: requiredSetting("DATABASE_URL"), max: 10 });
  } else {
    throw new Error(`Unsupported DATABASE_AUTH configuration: ${auth}`);
  }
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
