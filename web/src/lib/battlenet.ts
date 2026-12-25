import "server-only";

export const regions = ["us", "eu", "kr", "tw"] as const;
export const MAX_CHARACTER_LEVEL = 90;
export type Region = (typeof regions)[number];
export type Specialization = { id: number; name: string };
export type LockedSpecialization = Specialization & { icon: string | null };
export type OwnedCharacter = {
  id: number;
  name: string;
  realm: string;
  realmSlug: string;
  level: number;
  classId: number;
  className: string;
};
export type Character = OwnedCharacter & {
  itemLevel: number | null;
  spec: string | null;
  icon: string | null;
  profileUnavailable: boolean;
  detailsSkipped: boolean;
  lockedSpec?: LockedSpecialization;
};
export type SavedCharacter = Pick<Character, "id" | "name" | "realm" | "realmSlug" | "itemLevel" | "spec" | "icon"> &
  Partial<Pick<Character, "level" | "classId" | "className" | "profileUnavailable" | "detailsSkipped" | "lockedSpec">>;

export function characterKey(character: Pick<OwnedCharacter, "realmSlug" | "id">): string {
  return `${character.realmSlug}:${character.id}`;
}

export function armoryUrl(region: Region, character: Pick<OwnedCharacter, "realmSlug" | "name">): string {
  const realm = encodeURIComponent(character.realmSlug.toLowerCase());
  const name = encodeURIComponent(character.name.toLowerCase());
  return `https://worldofwarcraft.blizzard.com/en-us/character/${region}/${realm}/${name}`;
}

export function compareCharacters(a: Character, b: Character): number {
  const itemLevelOrder = a.itemLevel === b.itemLevel ? 0
    : a.itemLevel === null ? 1
      : b.itemLevel === null ? -1
        : b.itemLevel - a.itemLevel;
  return b.level - a.level || itemLevelOrder || a.name.localeCompare(b.name) || a.realm.localeCompare(b.realm);
}

export function withSavedDetails(character: Character, saved: SavedCharacter | undefined): Character {
  if (!character.detailsSkipped || !saved) return character;
  return {
    ...character,
    itemLevel: saved.itemLevel,
    spec: saved.lockedSpec ? character.spec : saved.spec,
    icon: saved.lockedSpec ? character.icon : saved.icon,
  };
}

export function withLockedSpec(character: Character, lockedSpec: LockedSpecialization | undefined): Character {
  if (!lockedSpec) return character;
  return { ...character, spec: lockedSpec.name, icon: lockedSpec.icon, lockedSpec };
}

export function validCharacterSelection(selected: FormDataEntryValue[]): selected is string[] {
  return selected.length <= 8 && selected.every((item) => typeof item === "string") &&
    new Set(selected).size === selected.length;
}

type Summary = {
  wow_accounts?: { characters?: {
    id: number;
    name: string;
    realm: { name: string; slug: string };
    level: number;
    playable_class: { id: number; name: string };
  }[] }[];
};
type Profile = {
  equipped_item_level?: number;
  active_spec?: { id: number; name: string };
};
type Media = { assets?: { key: string; value: string }[] };
type ClassData = { specializations?: Specialization[] };

class BattleNetError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Battle.net API returned ${status}`);
    this.status = status;
  }
}

export function isRateLimited(error: unknown): boolean {
  return error instanceof BattleNetError && error.status === 429;
}

type Details = Pick<Character, "itemLevel" | "spec" | "icon" | "profileUnavailable" | "detailsSkipped">;
type CacheEntry<T> = { expiresAt: number; value: Promise<T> };
const detailCache = new Map<string, CacheEntry<Details>>();
const iconCache = new Map<string, CacheEntry<string | null>>();
const classCache = new Map<string, CacheEntry<Specialization[]>>();

function cached<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  ttl: number,
  load: () => Promise<T>,
): Promise<T> {
  const previous = cache.get(key);
  if (previous && previous.expiresAt > Date.now()) return previous.value;
  cache.delete(key);
  if (cache.size >= 500) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const entry = { expiresAt: Date.now() + ttl, value: load() };
  cache.set(key, entry);
  void entry.value.catch(() => {
    if (cache.get(key) === entry) cache.delete(key);
  });
  return entry.value;
}

async function get<T>(region: Region, path: string, namespace: string, token: string): Promise<T> {
  const url = new URL(path, `https://${region}.api.blizzard.com`);
  url.searchParams.set("namespace", `${namespace}-${region}`);
  url.searchParams.set("locale", { us: "en_US", eu: "en_GB", kr: "ko_KR", tw: "zh_TW" }[region]);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new BattleNetError(response.status);
  return response.json() as Promise<T>;
}

function specIcon(region: Region, token: string, id: number) {
  return cached(iconCache, `${region}:${id}`, 24 * 60 * 60 * 1000, () =>
    get<Media>(region, `/data/wow/media/playable-specialization/${id}`, "static", token)
      .then((media) => {
        const value = media.assets?.find((asset) => asset.key === "icon")?.value;
        return value && /^https:\/\/render(?:-[a-z]+)?\.worldofwarcraft\.com\//.test(value) ? value : null;
      })
      .catch((error: unknown) => {
        if (error instanceof BattleNetError && error.status === 404) return null;
        throw error;
      }),
  );
}

export async function classSpecializations(region: Region, token: string, classId: number): Promise<Specialization[]> {
  return cached(classCache, `${region}:${classId}`, 24 * 60 * 60 * 1000, async () => {
    const data = await get<ClassData>(region, `/data/wow/playable-class/${classId}`, "static", token);
    if (!Array.isArray(data.specializations) || data.specializations.some(
      (spec) => !Number.isSafeInteger(spec.id) || spec.id <= 0 || typeof spec.name !== "string" || !spec.name,
    )) {
      throw new Error("Battle.net returned invalid class specializations");
    }
    return data.specializations.map(({ id, name }) => ({ id, name }));
  });
}

export async function resolveLockedSpec(
  region: Region,
  token: string,
  classId: number,
  specId: number,
  saved?: SavedCharacter,
): Promise<LockedSpecialization | undefined> {
  if (saved?.classId === classId && saved.lockedSpec?.id === specId) return saved.lockedSpec;
  const spec = (await classSpecializations(region, token, classId)).find((item) => item.id === specId);
  if (!spec) return undefined;
  return { ...spec, icon: await specIcon(region, token, spec.id) };
}

export async function characters(region: Region, token: string): Promise<OwnedCharacter[]> {
  const summary = await get<Summary>(region, "/profile/user/wow", "profile", token);
  const owned = summary.wow_accounts?.flatMap((account) => account.characters ?? []) ?? [];
  return owned.map((character) => ({
    id: character.id,
    name: character.name,
    realm: character.realm.name,
    realmSlug: character.realm.slug,
    level: character.level,
    classId: character.playable_class.id,
    className: character.playable_class.name,
  })).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name) || a.realm.localeCompare(b.realm));
}

export async function characterDetails(
  region: Region,
  token: string,
  owned: OwnedCharacter[],
  userId: string,
): Promise<Character[]> {
  async function details(character: OwnedCharacter): Promise<Character> {
    if (character.level !== MAX_CHARACTER_LEVEL) {
      return { ...character, itemLevel: null, spec: null, icon: null, profileUnavailable: false, detailsSkipped: true };
    }
    const key = JSON.stringify([userId, region, character.realmSlug, character.id, character.name]);
    const detail = await cached(detailCache, key, 5 * 60 * 1000, async (): Promise<Details> => {
      const path = `/profile/wow/character/${encodeURIComponent(character.realmSlug)}/${encodeURIComponent(character.name.toLowerCase())}`;
      let profile: Profile;
      try {
        profile = await get<Profile>(region, path, "profile", token);
      } catch (error) {
        if (error instanceof BattleNetError && error.status === 404) {
          return { itemLevel: null, spec: null, icon: null, profileUnavailable: true, detailsSkipped: false };
        }
        throw error;
      }
      return {
        itemLevel: profile.equipped_item_level ?? null,
        spec: profile.active_spec?.name ?? null,
        icon: profile.active_spec ? await specIcon(region, token, profile.active_spec.id) : null,
        profileUnavailable: false,
        detailsSkipped: false,
      };
    });
    return { ...character, ...detail };
  }

  const result: Character[] = [];
  for (let index = 0; index < owned.length; index += 2) {
    result.push(...await Promise.all(owned.slice(index, index + 2).map(details)));
  }
  return result;
}
