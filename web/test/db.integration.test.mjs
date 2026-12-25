import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { registerHooks } from "node:module";

test("SQL Server supports roster actions and enforces concurrent limits", {
  skip: !process.env.SQL_TEST_DATABASE_URL,
  timeout: 120000,
}, async (t) => {
  const previous = {
    auth: process.env.DATABASE_AUTH,
    url: process.env.DATABASE_URL,
  };
  process.env.DATABASE_AUTH = "connection-string";
  process.env.DATABASE_URL = process.env.SQL_TEST_DATABASE_URL;
  const users = new AsyncLocalStorage();
  globalThis.sqlIntegration = { currentUser: () => users.getStore() };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const mocks = {
        "@/lib/auth": "export async function currentUser() { return globalThis.sqlIntegration.currentUser(); }",
        "next/navigation": "export function redirect(path) { throw Object.assign(new Error('redirect'), { path }); }",
      };
      if (specifier in mocks) {
        return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
      }
      if (specifier === "@/lib/db" || specifier === "@/lib/battlenet") {
        return { url: new URL(`../src/lib/${specifier.slice(6)}.ts`, import.meta.url).href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  const { database, parseCharacters } = await import("../src/lib/db.ts");
  const { createRoster, rotateInvite, revokeInvite, joinRoster, saveCharacters } = await import("../src/app/actions.ts");
  hooks.deregister();
  t.after(async () => {
    if (globalThis.rosterPool) await (await globalThis.rosterPool).close();
    delete globalThis.rosterPool;
    delete globalThis.rosterSchema;
    delete globalThis.sqlIntegration;
    if (previous.auth === undefined) delete process.env.DATABASE_AUTH;
    else process.env.DATABASE_AUTH = previous.auth;
    if (previous.url === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous.url;
  });

  const suffix = randomUUID();
  const owner = { sub: `owner-${suffix}`, battleTag: "Owner#1", accessToken: "token", expiresAt: Date.now() + 60000 };
  const run = (user, fn) => users.run(user, async () => {
    try {
      await fn();
      throw new Error("Expected redirect");
    } catch (error) {
      if (error.path) return error.path;
      throw error;
    }
  });
  const form = () => {
    const data = new FormData();
    data.set("name", "Test roster");
    data.set("region", "eu");
    return data;
  };

  const created = await Promise.all(Array.from({ length: 6 }, () => run(owner, () => createRoster(form()))));
  assert.equal(created.filter((path) => path.startsWith("/rosters/")).length, 5);
  assert.equal(created.filter((path) => path === "/?error=roster-limit").length, 1);
  const id = created.find((path) => path.startsWith("/rosters/")).split("/").at(-1);
  const inviteForm = new FormData();
  inviteForm.set("rosterId", id);
  await run(owner, () => rotateInvite(inviteForm));
  const db = await database();
  const roster = await db.query("SELECT invite_token FROM rosters WHERE id = @p1", [id]);
  const token = roster.rows[0].invite_token;
  const joins = await Promise.all(Array.from({ length: 51 }, (_, index) => {
    const invite = new FormData();
    invite.set("token", token);
    return run({ sub: `member-${index}-${suffix}`, battleTag: `Member${index}#1` }, () => joinRoster(invite));
  }));
  assert.equal(joins.filter((path) => path.toLowerCase() === `/rosters/${id}`.toLowerCase()).length, 49, JSON.stringify(joins.slice(0, 3)));
  assert.equal(joins.filter((path) => path === `/invite/${token}?error=full`).length, 2);
  const count = await db.query("SELECT COUNT(*) AS count FROM roster_members WHERE roster_id = @p1", [id]);
  assert.equal(count.rows[0].count, 50);

  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname === "/profile/user/wow") {
      return Response.json({ wow_accounts: [{ characters: [{
        id: 7, name: "Hero", realm: { name: "Realm", slug: "realm" }, level: 90,
        playable_class: { id: 1, name: "Warrior" },
      }] }] });
    }
    if (url.pathname.startsWith("/profile/")) return Response.json({ equipped_item_level: 710 });
    throw new Error(`Unexpected Battle.net request: ${url.pathname}`);
  });
  const selection = new FormData();
  selection.set("rosterId", id);
  selection.append("character", "realm:7");
  await run(owner, () => saveCharacters(selection));
  const saved = await db.query("SELECT characters FROM roster_members WHERE roster_id = @p1 AND user_id = @p2", [id, owner.sub]);
  assert.equal(parseCharacters(saved.rows[0].characters)[0].itemLevel, 710);

  await run(owner, () => revokeInvite(inviteForm));
  const revoked = new FormData();
  revoked.set("token", token);
  const outcome = await run({ sub: `late-${suffix}`, battleTag: "Late#1" }, () => joinRoster(revoked));
  assert.equal(outcome, `/invite/${token}?error=invalid`);
});
