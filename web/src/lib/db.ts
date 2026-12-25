import "server-only";

import sql from "mssql";
import type { SavedCharacter } from "@/lib/battlenet";

type QueryResult<T> = { rows: T[]; rowCount: number };
type Queryable = {
  query<T = Record<string, unknown>>(text: string, values?: string[]): Promise<QueryResult<T>>;
};

const globalDb = globalThis as typeof globalThis & {
  rosterPool?: Promise<sql.ConnectionPool>;
  rosterSchema?: Promise<void>;
};

function requiredSetting(name: string): string {
  const value = process.env[name];
  if (!value || value.startsWith("@Microsoft.KeyVault(")) {
    throw new Error(`Missing or unresolved ${name} configuration`);
  }
  return value;
}

function pool(): Promise<sql.ConnectionPool> {
  if (globalDb.rosterPool) return globalDb.rosterPool;
  const auth = process.env.DATABASE_AUTH;
  let connection: sql.ConnectionPool;
  if (auth === "managed-identity") {
    connection = new sql.ConnectionPool({
      server: requiredSetting("DATABASE_HOST"),
      database: requiredSetting("DATABASE_NAME"),
      authentication: { type: "azure-active-directory-msi-app-service", options: {} },
      options: {
        encrypt: true,
        trustServerCertificate: false,
        maxRetriesOnTransientErrors: 18,
        connectionRetryInterval: 5000,
      },
      connectionTimeout: 60000,
      pool: { min: 0, max: 10, idleTimeoutMillis: 10000, acquireTimeoutMillis: 120000, createTimeoutMillis: 120000 },
    });
  } else if (!auth || auth === "connection-string") {
    connection = new sql.ConnectionPool(requiredSetting("DATABASE_URL"));
  } else {
    throw new Error(`Unsupported DATABASE_AUTH configuration: ${auth}`);
  }
  connection.on("error", (error) => console.error("SQL connection pool error:", error));
  globalDb.rosterPool = connection.connect().catch((error: unknown) => {
    globalDb.rosterPool = undefined;
    throw error;
  });
  return globalDb.rosterPool;
}

function queryable(parent: sql.ConnectionPool | sql.Transaction): Queryable {
  return {
    async query<T>(text: string, values: string[] = []): Promise<QueryResult<T>> {
      const request = parent.request();
      values.forEach((value, index) => request.input(`p${index + 1}`, value));
      const result = await request.query<T>(text);
      return {
        rows: result.recordset ?? [],
        rowCount: result.rowsAffected.reduce((total, count) => total + count, 0),
      };
    },
  };
}

export function parseCharacters(value: string): SavedCharacter[] {
  const characters: unknown = JSON.parse(value);
  if (!Array.isArray(characters)) throw new Error("Stored character selection is not an array");
  return characters;
}

async function initialize() {
  const db = await pool();
  const tx = new sql.Transaction(db);
  await tx.begin();
  try {
    await queryable(tx).query(`
      DECLARE @lockResult int;
      EXEC @lockResult = sp_getapplock @Resource = 'roster-schema',
        @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
      IF @lockResult < 0 THROW 51000, 'Could not lock roster schema', 1;
      IF OBJECT_ID(N'dbo.rosters', N'U') IS NULL
      BEGIN
        CREATE TABLE dbo.rosters (
          id uniqueidentifier NOT NULL PRIMARY KEY,
          name nvarchar(80) NOT NULL,
          region varchar(2) NOT NULL CHECK (region IN ('us', 'eu', 'kr', 'tw')),
          owner_id nvarchar(256) COLLATE Latin1_General_100_BIN2 NOT NULL,
          invite_token nvarchar(64) COLLATE Latin1_General_100_BIN2 NULL,
          created_at datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
        );
        CREATE UNIQUE INDEX IX_rosters_invite_token ON dbo.rosters(invite_token)
          WHERE invite_token IS NOT NULL;
      END;
      IF OBJECT_ID(N'dbo.roster_members', N'U') IS NULL
      BEGIN
        CREATE TABLE dbo.roster_members (
          roster_id uniqueidentifier NOT NULL REFERENCES dbo.rosters(id) ON DELETE CASCADE,
          user_id nvarchar(256) COLLATE Latin1_General_100_BIN2 NOT NULL,
          battle_tag nvarchar(256) NOT NULL,
          characters nvarchar(max) NOT NULL DEFAULT N'[]' CHECK (ISJSON(characters) = 1),
          joined_at datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
          PRIMARY KEY (roster_id, user_id)
        );
      END;
    `);
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function database(): Promise<Queryable> {
  globalDb.rosterSchema ??= initialize().catch((error: unknown) => {
    globalDb.rosterSchema = undefined;
    throw error;
  });
  await globalDb.rosterSchema;
  return queryable(await pool());
}

export async function transaction<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
  await database();
  const tx = new sql.Transaction(await pool());
  await tx.begin();
  try {
    const result = await fn(queryable(tx));
    await tx.commit();
    return result;
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}
