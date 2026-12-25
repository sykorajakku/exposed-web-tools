import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const mock = `
  class Request {
    constructor() { this.values = {}; }
    input(name, value) { this.values[name] = value; return this; }
    async query(text) {
      globalThis.dbTest.queries.push({ text, values: this.values });
      if (globalThis.dbTest.failQuery && text.includes(globalThis.dbTest.failQuery)) throw new Error("query failed");
      return { recordset: globalThis.dbTest.rows, rowsAffected: globalThis.dbTest.affected };
    }
  }
  class ConnectionPool {
    constructor(config) { this.config = config; globalThis.dbTest.pools.push(this); }
    on() { return this; }
    async connect() {
      if (globalThis.dbTest.failConnect) throw new Error("connection failed");
      return this;
    }
    request() { return new Request(); }
  }
  class Transaction {
    async begin() { globalThis.dbTest.transactions.push("begin"); }
    async commit() { globalThis.dbTest.transactions.push("commit"); }
    async rollback() { globalThis.dbTest.transactions.push("rollback"); }
    request() { return new Request(); }
  }
  export default { ConnectionPool, Transaction };
`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "mssql") {
      return { url: `data:text/javascript,${encodeURIComponent(mock)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { database, parseCharacters, transaction } = await import("../src/lib/db.ts");
hooks.deregister();

const settings = ["DATABASE_AUTH", "DATABASE_HOST", "DATABASE_NAME", "DATABASE_URL"];

function setup(t, env) {
  const original = Object.fromEntries(settings.map((key) => [key, process.env[key]]));
  for (const key of settings) delete process.env[key];
  Object.assign(process.env, env);
  delete globalThis.rosterPool;
  delete globalThis.rosterSchema;
  globalThis.dbTest = { pools: [], queries: [], transactions: [], rows: [], affected: [] };
  t.after(() => {
    for (const key of settings) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
    delete globalThis.rosterPool;
    delete globalThis.rosterSchema;
    delete globalThis.dbTest;
  });
}

const managedSettings = {
  DATABASE_AUTH: "managed-identity",
  DATABASE_HOST: "rosters.database.windows.net",
  DATABASE_NAME: "rosters",
};

test("Azure SQL uses managed identity, verified TLS and an idle-closing pool", async (t) => {
  setup(t, { ...managedSettings, DATABASE_URL: "ignored" });
  await Promise.all([database(), database()]);
  assert.equal(globalThis.dbTest.pools.length, 1);
  const config = globalThis.dbTest.pools[0].config;
  assert.equal(config.server, managedSettings.DATABASE_HOST);
  assert.equal(config.database, managedSettings.DATABASE_NAME);
  assert.deepEqual(config.authentication, { type: "azure-active-directory-msi-app-service", options: {} });
  assert.deepEqual(config.options, {
    encrypt: true,
    trustServerCertificate: false,
    maxRetriesOnTransientErrors: 18,
    connectionRetryInterval: 5000,
  });
  assert.equal(config.pool.min, 0);
  assert.equal(config.pool.idleTimeoutMillis, 10000);
  assert.equal(globalThis.dbTest.queries.length, 1);
});

test("local SQL Server accepts an explicit connection string", async (t) => {
  setup(t, { DATABASE_URL: "Server=localhost;Database=rosters" });
  await database();
  assert.equal(globalThis.dbTest.pools[0].config, "Server=localhost;Database=rosters");
});

test("missing settings, unsupported auth and failed connections surface errors", async (t) => {
  setup(t, { ...managedSettings, DATABASE_HOST: "" });
  await assert.rejects(database(), /Missing or unresolved DATABASE_HOST/);
  process.env.DATABASE_AUTH = "unexpected";
  await assert.rejects(database(), /Unsupported DATABASE_AUTH/);
  Object.assign(process.env, managedSettings);
  globalThis.dbTest.failConnect = true;
  await assert.rejects(database(), /connection failed/);
  globalThis.dbTest.failConnect = false;
  await database();
  assert.equal(globalThis.dbTest.pools.length, 2);
});

test("queries bind parameters and transactions roll back failures", async (t) => {
  setup(t, managedSettings);
  const db = await database();
  globalThis.dbTest.rows = [{ name: "Hero" }];
  globalThis.dbTest.affected = [1];
  assert.deepEqual(await db.query("SELECT @p1", ["Hero"]), { rows: [{ name: "Hero" }], rowCount: 1 });
  assert.deepEqual(globalThis.dbTest.queries.at(-1).values, { p1: "Hero" });
  globalThis.dbTest.failQuery = "bad";
  await assert.rejects(transaction((client) => client.query("bad")), /query failed/);
  assert.deepEqual(globalThis.dbTest.transactions, ["begin", "commit", "begin", "rollback"]);
});

test("stored character JSON must be an array", () => {
  assert.deepEqual(parseCharacters('[{"name":"Hero"}]'), [{ name: "Hero" }]);
  assert.throws(() => parseCharacters("{}"), /not an array/);
  assert.throws(() => parseCharacters("invalid"), SyntaxError);
});
