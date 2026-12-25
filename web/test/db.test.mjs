import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const mocks = {
  "@azure/identity": `export class ManagedIdentityCredential {
    async getToken(scope) { return globalThis.dbTest.getToken(scope); }
  }`,
  pg: `export class Pool {
    constructor(options) { this.options = options; globalThis.dbTest.pools.push(this); }
    async connect() {
      return { async query() {}, release() {} };
    }
  }`,
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in mocks) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { database } = await import("../src/lib/db.ts");
hooks.deregister();

const settings = ["DATABASE_AUTH", "DATABASE_HOST", "DATABASE_NAME", "DATABASE_USER", "DATABASE_URL"];

function setup(t, env) {
  const original = Object.fromEntries(settings.map((key) => [key, process.env[key]]));
  for (const key of settings) delete process.env[key];
  Object.assign(process.env, env);
  delete globalThis.rosterPool;
  delete globalThis.rosterSchema;
  globalThis.dbTest = { pools: [], getToken: async () => ({ token: "token" }) };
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
  DATABASE_HOST: "rosters.postgres.database.azure.com",
  DATABASE_NAME: "rosters",
  DATABASE_USER: "web-app",
};

test("managed identity supplies a fresh token for each connection with verified TLS", async (t) => {
  setup(t, { ...managedSettings, DATABASE_URL: "postgres://ignored:secret@localhost/ignored" });
  const scopes = [];
  globalThis.dbTest.getToken = async (scope) => {
    scopes.push(scope);
    return { token: `token-${scopes.length}` };
  };
  const pool = await database();
  assert.equal(pool.options.host, managedSettings.DATABASE_HOST);
  assert.equal(pool.options.database, managedSettings.DATABASE_NAME);
  assert.equal(pool.options.user, managedSettings.DATABASE_USER);
  assert.deepEqual(pool.options.ssl, { rejectUnauthorized: true });
  assert.equal(pool.options.connectionString, undefined);
  assert.equal(await pool.options.password(), "token-1");
  assert.equal(await pool.options.password(), "token-2");
  assert.deepEqual(scopes, Array(2).fill("https://ossrdbms-aad.database.windows.net/.default"));
  assert.equal(await database(), pool);
});

test("managed identity token failures are propagated", async (t) => {
  setup(t, managedSettings);
  const pool = await database();
  globalThis.dbTest.getToken = async () => null;
  await assert.rejects(pool.options.password(), /did not return a PostgreSQL access token/);
  globalThis.dbTest.getToken = async () => { throw new Error("identity unavailable"); };
  await assert.rejects(pool.options.password(), /identity unavailable/);
});

test("local connections continue to use DATABASE_URL", async (t) => {
  setup(t, { DATABASE_URL: "postgres://localhost/rosters" });
  const pool = await database();
  assert.equal(pool.options.connectionString, "postgres://localhost/rosters");
  assert.equal(pool.options.password, undefined);
});

test("missing and unsupported database configurations fail explicitly", async (t) => {
  setup(t, { ...managedSettings, DATABASE_USER: "" });
  await assert.rejects(database(), /Missing or unresolved DATABASE_USER/);
  process.env.DATABASE_AUTH = "unexpected";
  await assert.rejects(database(), /Unsupported DATABASE_AUTH/);
  delete process.env.DATABASE_AUTH;
  process.env.DATABASE_URL = "@Microsoft.KeyVault(unresolved)";
  await assert.rejects(database(), /Missing or unresolved DATABASE_URL/);
  assert.equal(globalThis.dbTest.pools.length, 0);
});
