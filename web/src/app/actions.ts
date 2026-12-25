"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { characterDetails, characterKey, characters, classSpecializations, isRateLimited, regions, resolveLockedSpec, validCharacterSelection, withLockedSpec, withSavedDetails, type Character, type Region } from "@/lib/battlenet";
import { database, parseCharacters, transaction } from "@/lib/db";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^[a-f0-9]{64}$/;

async function user() {
  const result = await currentUser();
  if (!result) redirect("/");
  return result;
}

function rosterId(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !uuid.test(value)) throw new Error("Invalid roster ID");
  return value;
}

export async function createRoster(form: FormData) {
  const actor = await user();
  const name = form.get("name");
  const region = form.get("region");
  if (typeof name !== "string" || !name.trim() || name.trim().length > 80 ||
      typeof region !== "string" || !regions.includes(region as Region)) {
    redirect("/?error=invalid");
  }
  const id = randomUUID();
  const created = await transaction(async (client) => {
    const lock = `roster-owner:${createHash("sha256").update(actor.sub).digest("hex")}`;
    await client.query(
      `DECLARE @result int;
       EXEC @result = sp_getapplock @Resource = @p1, @LockMode = 'Exclusive',
         @LockOwner = 'Transaction', @LockTimeout = 15000;
       IF @result < 0 THROW 51000, 'Could not lock roster owner', 1;`,
      [lock],
    );
    const count = await client.query<{ count: number }>(
      "SELECT count(*) AS count FROM rosters WHERE owner_id = @p1", [actor.sub],
    );
    if (Number(count.rows[0].count) >= 5) return false;
    await client.query(
      "INSERT INTO rosters (id, name, region, owner_id) VALUES (@p1, @p2, @p3, @p4)",
      [id, name.trim(), region, actor.sub],
    );
    await client.query(
      "INSERT INTO roster_members (roster_id, user_id, battle_tag) VALUES (@p1, @p2, @p3)",
      [id, actor.sub, actor.battleTag],
    );
    return true;
  });
  if (!created) redirect("/?error=roster-limit");
  redirect(`/rosters/${id}`);
}

export async function rotateInvite(form: FormData) {
  const actor = await user();
  const id = rosterId(form.get("rosterId"));
  const token = randomBytes(32).toString("hex");
  const result = await (await database()).query(
    "UPDATE rosters SET invite_token = @p1 WHERE id = @p2 AND owner_id = @p3",
    [token, id, actor.sub],
  );
  if (!result.rowCount) throw new Error("Roster not found or access denied");
  redirect(`/rosters/${id}`);
}

export async function revokeInvite(form: FormData) {
  const actor = await user();
  const id = rosterId(form.get("rosterId"));
  const result = await (await database()).query(
    "UPDATE rosters SET invite_token = NULL WHERE id = @p1 AND owner_id = @p2",
    [id, actor.sub],
  );
  if (!result.rowCount) throw new Error("Roster not found or access denied");
  redirect(`/rosters/${id}`);
}

export async function joinRoster(form: FormData) {
  const actor = await user();
  const token = form.get("token");
  if (typeof token !== "string" || !tokenPattern.test(token)) throw new Error("Invalid invite");
  const result = await transaction(async (client) => {
    const roster = await client.query<{ id: string }>(
      "SELECT id FROM rosters WITH (UPDLOCK, HOLDLOCK) WHERE invite_token = @p1", [token],
    );
    if (!roster.rows.length) return { error: "invalid" } as const;
    const id = roster.rows[0].id;
    const existing = await client.query(
      "SELECT 1 AS present FROM roster_members WHERE roster_id = @p1 AND user_id = @p2", [id, actor.sub],
    );
    if (existing.rows.length) return { id } as const;
    const count = await client.query<{ count: number }>(
      "SELECT count(*) AS count FROM roster_members WHERE roster_id = @p1", [id],
    );
    if (Number(count.rows[0].count) >= 50) return { error: "full" } as const;
    await client.query(
      "INSERT INTO roster_members (roster_id, user_id, battle_tag) VALUES (@p1, @p2, @p3)",
      [id, actor.sub, actor.battleTag],
    );
    return { id } as const;
  });
  if ("error" in result) redirect(`/invite/${token}?error=${result.error}`);
  redirect(`/rosters/${result.id}`);
}

async function specializationAccess(roster: string, classId: number): Promise<
  { ok: false; error: string } | { ok: true; region: Region; token: string }
> {
  const actor = await currentUser();
  if (!actor?.accessToken || !actor.expiresAt || actor.expiresAt <= Date.now()) {
    return { ok: false, error: "Your Battle.net authorization expired. Sign in again." };
  }
  if (typeof roster !== "string" || !uuid.test(roster) ||
      !Number.isInteger(classId) || classId < 1 || classId > 13) {
    return { ok: false, error: "Invalid roster or class." };
  }
  const result = await (await database()).query<{ region: Region }>(
    `SELECT r.region FROM rosters r JOIN roster_members m ON m.roster_id = r.id
     WHERE r.id = @p1 AND m.user_id = @p2`, [roster, actor.sub],
  );
  if (!result.rows.length) return { ok: false, error: "Roster not found or access denied." };
  return { ok: true, region: result.rows[0].region, token: actor.accessToken };
}

export async function rosterSpecializations(roster: string, classId: number) {
  const access = await specializationAccess(roster, classId);
  if (!access.ok) return { error: access.error } as const;
  try {
    const specializations = await classSpecializations(access.region, access.token, classId);
    return { specializations } as const;
  } catch (error) {
    console.error("Could not retrieve Battle.net specializations:", error);
    return { error: isRateLimited(error) ? "Battle.net is rate limiting requests. Please wait before trying again." : "Could not load specializations. Please try again." } as const;
  }
}

export async function rosterSpecialization(roster: string, classId: number, specId: number) {
  const access = await specializationAccess(roster, classId);
  if (!access.ok) return { error: access.error } as const;
  if (!Number.isSafeInteger(specId) || specId <= 0 || specId > 999999999) {
    return { error: "Invalid specialization." } as const;
  }
  try {
    const specialization = await resolveLockedSpec(access.region, access.token, classId, specId);
    return specialization ? { specialization } as const : { error: "Invalid specialization for this class." } as const;
  } catch (error) {
    console.error("Could not retrieve Battle.net specialization icon:", error);
    return { error: isRateLimited(error) ? "Battle.net is rate limiting requests. Please wait before trying again." : "Could not load the specialization icon. Please try again." } as const;
  }
}

export async function saveCharacters(form: FormData) {
  const actor = await user();
  const id = rosterId(form.get("rosterId"));
  const selected = form.getAll("character");
  if (!validCharacterSelection(selected)) {
    redirect(`/rosters/${id}/characters?error=limit`);
  }
  const membership = await (await database()).query<{ region: Region; characters: string }>(
    `SELECT r.region, m.characters FROM rosters r JOIN roster_members m ON m.roster_id = r.id
     WHERE r.id = @p1 AND m.user_id = @p2`, [id, actor.sub],
  );
  if (!membership.rows.length) throw new Error("Roster not found or access denied");
  if (!actor.accessToken || !actor.expiresAt || actor.expiresAt <= Date.now()) {
    redirect(`/rosters/${id}/characters?error=session`);
  }
  let available;
  try {
    available = await characters(membership.rows[0].region, actor.accessToken);
  } catch (error) {
    console.error("Could not retrieve Battle.net characters:", error);
    redirect(`/rosters/${id}/characters?error=${isRateLimited(error) ? "rate-limit" : "api"}`);
  }
  const owned = available.filter((character) => selected.includes(characterKey(character)));
  if (owned.length !== selected.length) redirect(`/rosters/${id}/characters?error=invalid`);
  const saved = new Map(parseCharacters(membership.rows[0].characters).map((character) => [characterKey(character), character]));
  const requestedSpecs = new Map<string, number | undefined>();
  for (const character of owned) {
    const key = characterKey(character);
    const values = form.getAll(`spec:${key}`);
    if (values.length > 1 || (values.length === 1 && typeof values[0] !== "string")) {
      redirect(`/rosters/${id}/characters?error=spec`);
    }
    const value = values.length ? values[0] : String(saved.get(key)?.lockedSpec?.id ?? "");
    if (typeof value !== "string" || (value !== "" && !/^[1-9]\d{0,8}$/.test(value))) {
      redirect(`/rosters/${id}/characters?error=spec`);
    }
    requestedSpecs.set(key, value ? Number(value) : undefined);
  }
  const chosen: Character[] = [];
  let invalidSpec = false;
  try {
    const details = await characterDetails(membership.rows[0].region, actor.accessToken, owned, actor.sub);
    for (const character of details) {
      const key = characterKey(character);
      const previous = saved.get(key);
      const requested = requestedSpecs.get(key);
      const lockedSpec = requested === undefined ? undefined
        : await resolveLockedSpec(membership.rows[0].region, actor.accessToken, character.classId, requested, previous);
      if (requested !== undefined && !lockedSpec) {
        invalidSpec = true;
        break;
      }
      chosen.push(withLockedSpec(withSavedDetails(character, previous), lockedSpec));
    }
  } catch (error) {
    console.error("Could not retrieve Battle.net character details:", error);
    redirect(`/rosters/${id}/characters?error=${isRateLimited(error) ? "rate-limit" : "api"}`);
  }
  if (invalidSpec) redirect(`/rosters/${id}/characters?error=spec`);
  const updated = await (await database()).query(
    `UPDATE roster_members SET characters = @p1, battle_tag = @p2
     WHERE roster_id = @p3 AND user_id = @p4`,
    [JSON.stringify(chosen), actor.battleTag, id, actor.sub],
  );
  if (!updated.rowCount) throw new Error("Roster not found or access denied");
  redirect(`/rosters/${id}`);
}
