import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const mocks = {
  "@/lib/auth": "export async function currentUser() { return globalThis.actionTest.user; }",
  "@/lib/db": "export async function database() { return globalThis.actionTest.db; } export function parseCharacters(value) { return JSON.parse(value); } export async function transaction() { throw new Error('Unexpected transaction'); }",
  "next/navigation": "export function redirect(path) { throw Object.assign(new Error('redirect'), { path }); }",
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in mocks) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    if (specifier === "@/lib/battlenet") {
      return { url: new URL("../src/lib/battlenet.ts", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { rosterSpecialization, rosterSpecializations, saveCharacters } = await import("../src/app/actions.ts");
hooks.deregister();

const rosterA = "00000000-0000-0000-0000-000000000001";
const rosterB = "00000000-0000-0000-0000-000000000002";
const character = { id: 7, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior" };
const lock = { id: 72, name: "Fury", icon: "https://render.worldofwarcraft.com/us/icons/56/fury.jpg" };
const saved = { ...character, itemLevel: 700, spec: lock.name, icon: lock.icon, lockedSpec: lock };

function setup() {
  const rows = new Map([
    [`${rosterA}:owner`, { region: "us", characters: [saved] }],
    [`${rosterB}:owner`, { region: "us", characters: [] }],
  ]);
  const queries = [];
  globalThis.actionTest = {
    user: { sub: "owner", battleTag: "Owner#1", accessToken: "token", expiresAt: Date.now() + 60000 },
    db: {
      async query(sql, values) {
        queries.push({ sql, values });
        if (sql.includes("SELECT r.region")) {
          const row = rows.get(`${values[0]}:${values[1]}`);
          return { rows: row ? [{ ...row, characters: JSON.stringify(row.characters) }] : [] };
        }
        if (sql.includes("UPDATE roster_members")) {
          const row = rows.get(`${values[2]}:${values[3]}`);
          if (!row) return { rowCount: 0 };
          row.characters = JSON.parse(values[0]);
          return { rowCount: 1 };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    },
  };
  return { rows, queries };
}

function selection(roster, spec) {
  const form = new FormData();
  form.set("rosterId", roster);
  form.append("character", "realm:7");
  if (spec !== undefined) form.set("spec:realm:7", spec);
  return form;
}

function mockBattleNet(t) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url.pathname);
    if (url.pathname === "/profile/user/wow") {
      return Response.json({ wow_accounts: [{ characters: [{
        id: 7, name: "Hero", realm: { name: "Realm", slug: "realm" }, level: 90, playable_class: { id: 1, name: "Warrior" },
      }] }] });
    }
    if (url.pathname.startsWith("/profile/")) return Response.json({ equipped_item_level: 710, active_spec: { id: 71, name: "Arms" } });
    if (url.pathname.startsWith("/data/wow/playable-class/")) return Response.json({ specializations: [{ id: 71, name: "Arms" }, { id: 72, name: "Fury" }] });
    if (url.pathname.endsWith("/72")) return Response.json({ assets: [{ key: "icon", value: lock.icon }] });
    return Response.json({ assets: [{ key: "icon", value: "https://render.worldofwarcraft.com/us/icons/56/arms.jpg" }] });
  });
  return calls;
}

test("saving preserves an existing lock without class lookups and only updates the current roster", async (t) => {
  const { rows, queries } = setup();
  const calls = mockBattleNet(t);
  await assert.rejects(saveCharacters(selection(rosterA, "72")), (error) => error.path === `/rosters/${rosterA}`);
  assert.equal(rows.get(`${rosterA}:owner`).characters[0].itemLevel, 710);
  assert.deepEqual(rows.get(`${rosterA}:owner`).characters[0].lockedSpec, lock);
  assert.deepEqual(rows.get(`${rosterB}:owner`).characters, []);
  assert.equal(calls.some((path) => path.includes("playable-class")), false);
  assert.match(queries.at(-1).sql, /WHERE roster_id = @p3 AND user_id = @p4/);
});

test("a newly locked specialization is validated and saved only to its roster", async (t) => {
  const { rows } = setup();
  mockBattleNet(t);
  await assert.rejects(saveCharacters(selection(rosterB, "72")), (error) => error.path === `/rosters/${rosterB}`);
  const selected = rows.get(`${rosterB}:owner`).characters[0];
  assert.deepEqual(selected.lockedSpec, lock);
  assert.equal(selected.spec, "Fury");
  assert.equal(selected.icon, lock.icon);
  assert.deepEqual(rows.get(`${rosterA}:owner`).characters[0], saved);
});

test("saving rejects a wrong-class spec and explicitly unlocks when requested", async (t) => {
  const { rows } = setup();
  mockBattleNet(t);
  await assert.rejects(saveCharacters(selection(rosterA, "999")), (error) => error.path === `/rosters/${rosterA}/characters?error=spec`);
  assert.deepEqual(rows.get(`${rosterA}:owner`).characters[0], saved);
  await assert.rejects(saveCharacters(selection(rosterA, "")), (error) => error.path === `/rosters/${rosterA}`);
  const unlocked = rows.get(`${rosterA}:owner`).characters[0];
  assert.equal(unlocked.spec, "Arms");
  assert.equal(unlocked.lockedSpec, undefined);
});

test("roster specialization lookup requires membership and character selection requires ownership", async (t) => {
  const { rows } = setup();
  mockBattleNet(t);
  globalThis.actionTest.user.sub = "outsider";
  assert.match((await rosterSpecializations(rosterA, 1)).error, /access denied/);
  await assert.rejects(saveCharacters(selection(rosterA, "72")), /access denied/);
  globalThis.actionTest.user.sub = "owner";
  const form = selection(rosterA, "72");
  form.set("character", "realm:999");
  await assert.rejects(saveCharacters(form), (error) => error.path === `/rosters/${rosterA}/characters?error=invalid`);
  assert.deepEqual(rows.get(`${rosterA}:owner`).characters[0], saved);
});

test("selected specialization icons are authorized, class-validated and cached", async (t) => {
  const { rows } = setup();
  rows.get(`${rosterA}:owner`).region = "eu";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url.pathname);
    if (url.pathname.includes("playable-class")) return Response.json({ specializations: [{ id: 501, name: "Frost" }] });
    return Response.json({ assets: [{ key: "icon", value: "https://render.worldofwarcraft.com/eu/icons/frost.jpg" }] });
  });
  const expected = { specialization: { id: 501, name: "Frost", icon: "https://render.worldofwarcraft.com/eu/icons/frost.jpg" } };
  assert.deepEqual(await rosterSpecialization(rosterA, 8, 501), expected);
  assert.deepEqual(await rosterSpecialization(rosterA, 8, 501), expected);
  assert.match((await rosterSpecialization(rosterA, 8, 502)).error, /Invalid specialization/);
  assert.deepEqual(calls, ["/data/wow/playable-class/8", "/data/wow/media/playable-specialization/501"]);
  globalThis.actionTest.user.sub = "outsider";
  assert.match((await rosterSpecialization(rosterA, 8, 501)).error, /access denied/);
  assert.equal(calls.length, 2);
});
