import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser, hasProfileAuthorization } from "@/lib/auth";
import { characterDetails, characterKey, characters, compareCharacters, isRateLimited, MAX_CHARACTER_LEVEL, withSavedDetails, type Character, type Region } from "@/lib/battlenet";
import { database, parseCharacters } from "@/lib/db";
import { saveCharacters } from "@/app/actions";
import CharacterPickerCard from "@/app/components/character-picker-card";

export default async function CharactersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const result = await (await database()).query<{ name: string; region: Region; characters: string }>(
    `SELECT r.name, r.region, m.characters FROM rosters r JOIN roster_members m ON m.roster_id = r.id
     WHERE r.id = @p1 AND m.user_id = @p2`, [id, user.sub],
  );
  if (!result.rows.length) notFound();
  const { name, region, characters: storedCharacters } = result.rows[0];
  const selected = parseCharacters(storedCharacters);
  const expired = !hasProfileAuthorization(user);
  let available: Character[] = [];
  let apiError: string | undefined = error === "rate-limit"
    ? "Battle.net is rate limiting requests. Please wait before trying again."
    : undefined;
  if (!expired && user.accessToken && !apiError) {
    try {
      const owned = await characters(region, user.accessToken);
      const details = await characterDetails(region, user.accessToken, owned, user.sub);
      const saved = new Map(selected.map((character) => [characterKey(character), character]));
      available = details.map((character) => withSavedDetails(character, saved.get(characterKey(character)))).sort(compareCharacters);
    } catch (cause) {
      console.error("Could not retrieve Battle.net characters:", cause);
      apiError = isRateLimited(cause) ? "Battle.net is rate limiting requests. Please wait before trying again." : "Battle.net could not load your characters. Please try again later.";
    }
  }
  return (
    <main className="roster-page character-picker">
      <Link className="character-picker-back" href={`/rosters/${id}`}>← Back to roster</Link>
      <header className="character-picker-heading character-picker-heading-with-actions">
        <div>
          <p className="character-picker-eyebrow">{name} · {region.toUpperCase()}</p>
          <h1>My characters</h1>
          <p>Choose the characters you want to bring to the roster.</p>
        </div>
        <div className="roster-heading-actions">
          <div className="character-picker-limit"><strong>8</strong><span>characters<br />maximum</span></div>
          {!expired && !apiError && (
            <button className="roster-primary-action" type="submit" form="character-picker-form">
              Save characters <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </header>
      {error && error !== "rate-limit" && <p role="alert">{error === "limit" ? "Select at most 8 different characters." : error === "session" ? "Your Battle.net authorization expired." : error === "api" ? "Battle.net could not load character details. Please try again." : error === "spec" ? "A selected specialization is invalid for that character." : "A selected character is no longer available."}</p>}
      {apiError && <><p role="alert">{apiError}</p><a href={`/rosters/${id}/characters`}>Try again</a></>}
      {expired ? <a href={`/login?next=${encodeURIComponent(`/rosters/${id}/characters`)}`}>Sign in again to load your characters</a> : !apiError && (
        <form id="character-picker-form" action={saveCharacters} className="character-picker-form">
          <input type="hidden" name="rosterId" value={id} />
          {available.length ? (
            <fieldset className="character-picker-fieldset">
              <legend>Choose your characters <span>· Sorted by level, then item level</span></legend>
              <div className="character-picker-grid">
                {available.map((character) => (
                  <CharacterPickerCard
                    key={`${id}:${characterKey(character)}`}
                    rosterId={id}
                    character={character}
                    selected={selected.some((item) => characterKey(item) === characterKey(character))}
                    initialLock={selected.find((item) => characterKey(item) === characterKey(character))?.lockedSpec}
                  />
                ))}
              </div>
              <p className="character-picker-note">Selections can be changed at any time. Specialization locks are saved with your selected characters for this roster.</p>
              {available.some((character) => character.detailsSkipped) && <p className="character-picker-note">Specialization and item level are only fetched for level {MAX_CHARACTER_LEVEL} characters. Previously saved details for other characters may be out of date.</p>}
              {available.some((character) => character.profileUnavailable) && <p className="character-picker-note">Some character profiles are unavailable from Battle.net. Their specialization and item level are not shown.</p>}
            </fieldset>
          ) : <p className="character-picker-empty">No characters found in this region.</p>}
        </form>
      )}
    </main>
  );
}
