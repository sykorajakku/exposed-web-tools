import test from "node:test";
import assert from "node:assert/strict";
import { armoryUrl, characters, characterDetails, characterKey, classSpecializations, compareCharacters, isRateLimited, resolveLockedSpec, validCharacterSelection, withLockedSpec, withSavedDetails } from "../src/lib/battlenet.ts";

test("character listing uses the roster region and user token", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options]);
    return Response.json({
      wow_accounts: [{ characters: [
        { id: 7, name: "Hero", realm: { name: "Realm", slug: "realm" }, level: 20, playable_class: { id: 1, name: "Warrior" } },
        { id: 8, name: "Mage", realm: { name: "Realm", slug: "realm" }, level: 80, playable_class: { id: 8, name: "Mage" } },
        { id: 9, name: "Archer", realm: { name: "Realm", slug: "realm" }, level: 80, playable_class: { id: 3, name: "Hunter" } },
      ] }],
    });
  });
  assert.deepEqual(await characters("eu", "user-token"), [
    { id: 9, name: "Archer", realm: "Realm", realmSlug: "realm", level: 80, classId: 3, className: "Hunter" },
    { id: 8, name: "Mage", realm: "Realm", realmSlug: "realm", level: 80, classId: 8, className: "Mage" },
    { id: 7, name: "Hero", realm: "Realm", realmSlug: "realm", level: 20, classId: 1, className: "Warrior" },
  ]);
  assert.equal(calls[0][0].hostname, "eu.api.blizzard.com");
  assert.equal(calls[0][0].searchParams.get("namespace"), "profile-eu");
  assert.equal(calls[0][1].headers.Authorization, "Bearer user-token");
});

test("character details use the selected region and Blizzard spec icon", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    if (url.pathname.startsWith("/profile/")) {
      return Response.json({ equipped_item_level: 650, active_spec: { id: 42, name: "Fury" } });
    }
    return Response.json({ assets: [{ key: "icon", value: "https://render.worldofwarcraft.com/us/icons/56/icon.jpg" }] });
  });
  const result = await characterDetails("us", "token", [
    { id: 7, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior" },
  ], "icon-test-user");
  assert.equal(result[0].itemLevel, 650);
  assert.equal(result[0].spec, "Fury");
  assert.equal(result[0].icon, "https://render.worldofwarcraft.com/us/icons/56/icon.jpg");
  assert.equal(calls[0].pathname, "/profile/wow/character/realm/hero");
  assert.equal(calls[0].searchParams.get("namespace"), "profile-us");
  assert.equal(calls[1].searchParams.get("namespace"), "static-us");
});

test("unavailable profiles remain selectable with an explicit unavailable status", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  const [result] = await characterDetails("eu", "token", [
    { id: 7, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior" },
  ], "unavailable-test-user");
  assert.equal(result.profileUnavailable, true);
  assert.equal(result.itemLevel, null);
  assert.equal(result.spec, null);
  assert.equal(result.icon, null);
});

test("character detail requests are bounded and shared spec icons are fetched once", async (t) => {
  let active = 0;
  let maxActive = 0;
  let iconRequests = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname.startsWith("/data/")) {
      iconRequests++;
      return Response.json({ assets: [] });
    }
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return Response.json({ active_spec: { id: 43, name: "Fury" } });
  });
  const owned = Array.from({ length: 10 }, (_, id) => ({
    id, name: `Hero${id}`, realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior",
  }));
  assert.equal((await characterDetails("us", "token", owned, "bounded-test-user")).length, 10);
  assert.ok(maxActive <= 2);
  assert.equal(iconRequests, 1);
});

test("character detail errors other than missing profiles are surfaced", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }));
  await assert.rejects(characterDetails("eu", "token", [
    { id: 7, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior" },
  ], "error-test-user"), /401/);
});

test("details are requested only for level 90, including when saving a selection", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url.pathname);
    return Response.json({ equipped_item_level: 700 });
  });
  const owned = [89, 90, 91].map((level) => ({
    id: level, name: `Hero${level}`, realm: "Realm", realmSlug: "realm", level, classId: 1, className: "Warrior",
  }));
  const result = await characterDetails("eu", "token", owned, "level-test-user");
  assert.deepEqual(calls, ["/profile/wow/character/realm/hero90"]);
  assert.deepEqual(result.map((character) => character.detailsSkipped), [true, false, true]);
  assert.equal(result[1].itemLevel, 700);
  await characterDetails("eu", "token", owned, "level-test-user");
  assert.equal(calls.length, 1);
});

test("previously saved lower-level details survive without being refreshed", () => {
  const skipped = { id: 1, name: "Hero", realm: "Realm", realmSlug: "realm", level: 89, classId: 1, className: "Warrior", itemLevel: null, spec: null, icon: null, profileUnavailable: false, detailsSkipped: true };
  const saved = { ...skipped, itemLevel: 650, spec: "Fury", icon: "https://render.worldofwarcraft.com/us/icons/56/icon.jpg", detailsSkipped: false };
  assert.deepEqual(withSavedDetails(skipped, saved), { ...skipped, itemLevel: 650, spec: "Fury", icon: saved.icon });
  assert.deepEqual(withSavedDetails(skipped, undefined), skipped);
  assert.deepEqual(withSavedDetails({ ...skipped, detailsSkipped: false }, saved), { ...skipped, detailsSkipped: false });
});

test("locked specs survive active-spec changes, and unlocking restores active details", async (t) => {
  const active = { id: 1, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior", itemLevel: 710, spec: "Arms", icon: "active-icon", profileUnavailable: false, detailsSkipped: false };
  const lockedSpec = { id: 71, name: "Fury", icon: "locked-icon" };
  const saved = { ...active, itemLevel: 700, spec: "Fury", icon: "locked-icon", lockedSpec };
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Unchanged locks must not call Battle.net"); });
  const lock = await resolveLockedSpec("eu", "token", active.classId, 71, saved);
  assert.deepEqual(withLockedSpec(withSavedDetails(active, saved), lock), { ...active, spec: "Fury", icon: "locked-icon", lockedSpec });
  assert.deepEqual(withLockedSpec(withSavedDetails(active, saved), undefined), active);
});

test("unlocking a lower-level character does not mistake the locked spec for the active spec", () => {
  const active = { id: 1, name: "Hero", realm: "Realm", realmSlug: "realm", level: 89, classId: 1, className: "Warrior", itemLevel: null, spec: null, icon: null, profileUnavailable: false, detailsSkipped: true };
  const lock = { id: 71, name: "Fury", icon: "locked-icon" };
  const saved = { ...active, itemLevel: 700, spec: lock.name, icon: lock.icon, lockedSpec: lock };
  const restored = withSavedDetails(active, saved);
  assert.equal(restored.itemLevel, 700);
  assert.equal(restored.spec, null);
  assert.equal(restored.icon, null);
  assert.equal(withLockedSpec(restored, lock).spec, "Fury");
});

test("locking validates the character class and reuses cached specialization icons", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    if (url.pathname.startsWith("/profile/")) return Response.json({ active_spec: { id: 4201, name: "Fury" } });
    if (url.pathname.startsWith("/data/wow/playable-class/")) {
      return Response.json({ specializations: [{ id: 4201, name: "Fury" }, { id: 7201, name: "Arms" }] });
    }
    return Response.json({ assets: [{ key: "icon", value: "https://render.worldofwarcraft.com/us/icons/56/arms.jpg" }] });
  });
  const owned = [{ id: 1, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 98, className: "Warrior" }];
  const [active] = await characterDetails("us", "token", owned, "lock-cache-test-user");
  assert.equal(active.spec, "Fury");
  assert.deepEqual(await classSpecializations("us", "token", 98), [{ id: 4201, name: "Fury" }, { id: 7201, name: "Arms" }]);
  assert.deepEqual(await resolveLockedSpec("us", "token", 98, 4201), { id: 4201, name: "Fury", icon: active.icon });
  assert.equal(await resolveLockedSpec("us", "token", 98, 999), undefined);
  assert.equal(await resolveLockedSpec("us", "token", 98, 999, { ...active, classId: 99, lockedSpec: { id: 999, name: "Other", icon: null } }), undefined);
  assert.deepEqual(await resolveLockedSpec("us", "token", 98, 7201), { id: 7201, name: "Arms", icon: "https://render.worldofwarcraft.com/us/icons/56/arms.jpg" });
  assert.deepEqual(calls.map((url) => url.pathname), [
    "/profile/wow/character/realm/hero",
    "/data/wow/media/playable-specialization/4201",
    "/data/wow/playable-class/98",
    "/data/wow/media/playable-specialization/7201",
  ]);
  assert.equal(calls[2].searchParams.get("namespace"), "static-us");
});

test("class lookup failures surface rate limits and do not cache failures", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return requests === 1 ? new Response(null, { status: 429 }) : Response.json({ specializations: [{ id: 73, name: "Arcane" }] });
  });
  await assert.rejects(classSpecializations("kr", "token", 97), isRateLimited);
  assert.deepEqual(await classSpecializations("kr", "token", 97), [{ id: 73, name: "Arcane" }]);
  assert.equal(requests, 2);
});

test("characters sort by level, item level, then name and realm", () => {
  const list = [
    { name: "Lower", realm: "Realm", level: 89, itemLevel: 999 },
    { name: "Unknown", realm: "Realm", level: 90, itemLevel: null },
    { name: "Same", realm: "Zulu", level: 90, itemLevel: 700 },
    { name: "Zero", realm: "Realm", level: 90, itemLevel: 0 },
    { name: "Same", realm: "Alpha", level: 90, itemLevel: 700 },
    { name: "Better", realm: "Realm", level: 90, itemLevel: 710 },
  ];
  assert.deepEqual(list.sort(compareCharacters).map(({ name, realm }) => `${name}-${realm}`), [
    "Better-Realm", "Same-Alpha", "Same-Zulu", "Zero-Realm", "Unknown-Realm", "Lower-Realm",
  ]);
});

test("detail caching is scoped by user and region", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return Response.json({ equipped_item_level: 700 });
  });
  const owned = [{ id: 1, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior" }];
  await characterDetails("eu", "token", owned, "cache-user-a");
  await characterDetails("eu", "token", owned, "cache-user-a");
  await characterDetails("eu", "token", owned, "cache-user-b");
  await characterDetails("us", "token", owned, "cache-user-a");
  assert.equal(requests, 3);
});

test("rate-limited requests are reported and not cached", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return requests === 1 ? new Response(null, { status: 429 }) : Response.json({ equipped_item_level: 700 });
  });
  const owned = [{ id: 1, name: "Hero", realm: "Realm", realmSlug: "realm", level: 90, classId: 1, className: "Warrior" }];
  await assert.rejects(characterDetails("eu", "token", owned, "rate-test-user"), isRateLimited);
  assert.equal((await characterDetails("eu", "token", owned, "rate-test-user"))[0].itemLevel, 700);
  assert.equal(requests, 2);
});

test("Battle.net errors do not silently return an empty character list", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }));
  await assert.rejects(characters("kr", "token"), /401/);
});

test("characters with the same ID on different realms have distinct selection keys", () => {
  assert.notEqual(characterKey({ id: 7, realmSlug: "one" }), characterKey({ id: 7, realmSlug: "two" }));
});

test("Armory links use the roster region and encode realm and character names", () => {
  const character = { realmSlug: "Les-Sentinelles", name: "Élïne" };
  for (const region of ["us", "eu", "kr", "tw"]) {
    assert.equal(
      armoryUrl(region, character),
      `https://worldofwarcraft.blizzard.com/en-us/character/${region}/les-sentinelles/%C3%A9l%C3%AFne`,
    );
  }
  assert.equal(
    armoryUrl("eu", { realmSlug: "realm/other", name: "Name?x=1" }),
    "https://worldofwarcraft.blizzard.com/en-us/character/eu/realm%2Fother/name%3Fx%3D1",
  );
});

test("character selection accepts at most eight distinct characters", () => {
  const eight = Array.from({ length: 8 }, (_, i) => `realm:${i}`);
  assert.equal(validCharacterSelection([]), true);
  assert.equal(validCharacterSelection(eight), true);
  assert.equal(validCharacterSelection([...eight, "realm:8"]), false);
  assert.equal(validCharacterSelection(["realm:1", "realm:1"]), false);
  assert.equal(validCharacterSelection([new File([], "invalid")]), false);
});
