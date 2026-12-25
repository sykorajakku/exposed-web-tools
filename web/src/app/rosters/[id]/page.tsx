import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { appOrigin, currentUser } from "@/lib/auth";
import { database, parseCharacters } from "@/lib/db";
import { armoryUrl, characterKey, type Region } from "@/lib/battlenet";
import { revokeInvite, rotateInvite } from "@/app/actions";
import CharacterCard from "@/app/components/character-card";

export default async function RosterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect("/");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const db = await database();
  const roster = await db.query<{ name: string; region: Region; owner_id: string; invite_token: string | null }>(
    `SELECT r.name, r.region, r.owner_id, CASE WHEN r.owner_id = @p2 THEN r.invite_token END AS invite_token FROM rosters r
     JOIN roster_members m ON m.roster_id = r.id WHERE r.id = @p1 AND m.user_id = @p2`, [id, user.sub],
  );
  if (!roster.rows.length) notFound();
  const data = roster.rows[0];
  const members = await db.query<{ user_id: string; battle_tag: string; characters: string }>(
    "SELECT user_id, battle_tag, characters FROM roster_members WHERE roster_id = @p1 ORDER BY joined_at, user_id", [id],
  );
  const players = members.rows.map((member) => ({ ...member, characters: parseCharacters(member.characters) }));
  return (
    <main className="roster-page character-picker roster-detail">
      <Link className="character-picker-back" href="/">← All rosters</Link>
      <header className="character-picker-heading">
        <div>
          <p className="character-picker-eyebrow">YOUR ROSTER · {data.region.toUpperCase()}</p>
          <h1>{data.name}</h1>
          <p>Your players and their characters, all in one place.</p>
        </div>
        <div className="roster-heading-actions">
          <div className="character-picker-limit">
            <strong>{players.length}</strong><span>of 50<br />players</span>
          </div>
          <Link className="roster-primary-action" href={`/rosters/${id}/characters`}>
            Edit my characters <span aria-hidden="true">→</span>
          </Link>
        </div>
      </header>
      {data.owner_id === user.sub && (
        <section className="roster-invitation" aria-labelledby="invitation-heading">
          <div className="roster-invitation-heading">
            <div>
              <h2 id="invitation-heading">Invite players</h2>
              <p>Share a link to bring more players into your roster.</p>
            </div>
            <span className="roster-invite-status">{data.invite_token ? "Link active" : "No active link"}</span>
          </div>
          {data.invite_token ? (
            <label className="roster-invite-label">Invitation link
              <input readOnly value={`${appOrigin()}/invite/${data.invite_token}`} />
            </label>
          ) : <p className="roster-invite-empty">Generate a link to invite other players.</p>}
          <div className="roster-invite-actions">
            <form action={rotateInvite}><input type="hidden" name="rosterId" value={id} /><button type="submit">{data.invite_token ? "Replace link" : "Generate link"}</button></form>
            {data.invite_token && <form action={revokeInvite}><input type="hidden" name="rosterId" value={id} /><button type="submit">Revoke link</button></form>}
            <p>Revoking a link does not remove existing members.</p>
          </div>
        </section>
      )}
      <section className="roster-players" aria-labelledby="players-heading">
        <div className="roster-players-heading">
          <div><p className="character-picker-eyebrow">THE TEAM</p><h2 id="players-heading">Players</h2></div>
          <span>{players.length} / 50 players</span>
        </div>
        {players.map((member) => (
          <div className="player-row" key={member.user_id}>
            <div className="player-identity">
              <span className="player-avatar" aria-hidden="true">{member.battle_tag.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{member.battle_tag}</strong>
                <div className="player-meta">
                  {member.user_id === data.owner_id && <span className="player-owner">Owner</span>}
                  {member.user_id === user.sub && <span>You</span>}
                  <span>{member.characters.length} / 8 characters</span>
                </div>
              </div>
            </div>
            <div className="character-grid">
              {member.characters.map((character) => (
                <CharacterCard key={characterKey(character)} character={character} armoryUrl={armoryUrl(data.region, character)} />
              ))}
              {!member.characters.length && <span className="roster-no-characters">No characters selected yet.</span>}
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
