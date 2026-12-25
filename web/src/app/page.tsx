import { currentUser } from "@/lib/auth";
import { database } from "@/lib/db";
import { createRoster } from "@/app/actions";
import Link from "next/link";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ login?: string; error?: string }>;
}) {
  const user = await currentUser();
  const { login, error } = await searchParams;
  const rosters = user ? (await (await database()).query<{ id: string; name: string; region: string; owner_id: string }>(
    `SELECT r.id, r.name, r.region, r.owner_id FROM rosters r
     JOIN roster_members m ON m.roster_id = r.id WHERE m.user_id = $1 ORDER BY r.created_at`,
    [user.sub],
  )).rows : [];
  const ownedCount = user ? rosters.filter((roster) => roster.owner_id === user.sub).length : 0;
  return (
    <main className="home-page character-picker">
      {login === "failed" && <p className="login-error" role="alert">Login failed. Please try again.</p>}
      {user ? (
        <>
          <header className="character-picker-heading home-heading">
            <div>
              <p className="character-picker-eyebrow">YOUR TEAMS · WORLD OF WARCRAFT</p>
              <h1>My rosters</h1>
              <p>All your rosters and their players, in one place.</p>
            </div>
            <div className="character-picker-limit"><strong>{ownedCount}</strong><span>of 5 owned<br />rosters</span></div>
          </header>
          <div className="home-layout">
            <section className="home-rosters" aria-labelledby="home-rosters-heading">
              <div className="roster-players-heading">
                <div><p className="character-picker-eyebrow">YOUR ROSTERS</p><h2 id="home-rosters-heading">Your teams</h2></div>
                <span>{rosters.length} {rosters.length === 1 ? "roster" : "rosters"}</span>
              </div>
              {rosters.length ? (
                <ul className="home-roster-grid">
                  {rosters.map((roster) => (
                    <li key={roster.id}>
                      <Link className="home-roster-card" href={`/rosters/${roster.id}`}>
                        <span className="home-roster-tags">
                          <span className="home-roster-region">{roster.region.toUpperCase()}</span>
                          <span>{roster.owner_id === user.sub ? "Owner" : "Member"}</span>
                        </span>
                        <strong>{roster.name}</strong>
                        <span className="home-roster-open">View roster <span aria-hidden="true">→</span></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <div className="home-roster-empty"><strong>No rosters yet</strong><p>Create a roster or join one using an invitation link.</p></div>}
            </section>
            <section className="home-create roster-invitation" aria-labelledby="create-roster-heading">
              <p className="character-picker-eyebrow">BUILD YOUR TEAM</p>
              <h2 id="create-roster-heading">Create a roster</h2>
              <p>Choose a name and region to get started. The region cannot be changed later.</p>
              {error && <p className="login-error" role="alert">{error === "roster-limit" ? "You already own 5 rosters." : "Enter a name and choose a region."}</p>}
              <form action={createRoster} className="create-roster">
                <label>Roster name <input name="name" required maxLength={80} placeholder="e.g. Raid team" /></label>
                <label>Region
                  <select name="region" defaultValue="eu">
                    <option value="eu">Europe</option>
                    <option value="us">Americas</option>
                    <option value="kr">Korea</option>
                    <option value="tw">Taiwan</option>
                  </select>
                </label>
                <button className="roster-primary-action" type="submit">Create roster <span aria-hidden="true">→</span></button>
              </form>
            </section>
          </div>
        </>
      ) : (
        <>
          <header className="character-picker-heading home-heading home-welcome">
            <div>
              <p className="character-picker-eyebrow">WORLD OF WARCRAFT · ROSTER TOOLS</p>
              <h1>Your team, together.</h1>
              <p>Bring your players and their characters together in one place.</p>
              <a className="roster-primary-action" href="/login">Sign in with Battle.net <span aria-hidden="true">→</span></a>
            </div>
          </header>
          <div className="home-features" aria-label="Roster features">
            <div><strong>5</strong><span>rosters you can own</span></div>
            <div><strong>50</strong><span>players per roster</span></div>
            <div><strong>8</strong><span>characters per player</span></div>
          </div>
        </>
      )}
    </main>
  );
}
