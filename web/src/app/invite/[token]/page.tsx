import type { Metadata } from "next";
import { cache } from "react";
import { appOrigin, currentUser } from "@/lib/auth";
import { database } from "@/lib/db";
import { joinRoster } from "@/app/actions";

type InviteProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
};

const invitation = cache(async (token: string) => {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const db = await database();
  const result = await db.query<{ name: string; battle_tag: string }>(
    `SELECT r.name, m.battle_tag FROM rosters r
     JOIN roster_members m ON m.roster_id = r.id AND m.user_id = r.owner_id
     WHERE r.invite_token = @p1`,
    [token],
  );
  return result.rows[0] ?? null;
});

export async function generateMetadata({ params }: Pick<InviteProps, "params">): Promise<Metadata> {
  const { token } = await params;
  const roster = await invitation(token);
  const title = roster ? `Join ${roster.name}` : "Invitation unavailable";
  const description = roster
    ? `${roster.battle_tag} invites you to join ${roster.name} on Exposed Web Tools.`
    : "This invitation is invalid or no longer available.";
  const image = new URL("/exposed-invite.png", appOrigin()).toString();
  return {
    title,
    description,
    icons: { icon: { url: "/exposed-invite.png", type: "image/png", sizes: "512x512" } },
    openGraph: { title, description, images: [{ url: image, width: 512, height: 512, alt: "Exposed Web Tools logo" }] },
    twitter: { card: "summary", title, description, images: [image] },
    robots: { index: false, follow: false },
  };
}

export default async function InvitePage({ params, searchParams }: InviteProps) {
  const { token } = await params;
  const { error } = await searchParams;
  const [roster, user] = await Promise.all([invitation(token), currentUser()]);
  return (
    <main className="home-page character-picker">
      <header className="character-picker-heading home-heading home-welcome">
        <div>
          <p className="character-picker-eyebrow">WORLD OF WARCRAFT · ROSTER INVITATION</p>
          <h1>{roster ? `Join ${roster.name}` : "You're invited."}</h1>
          <p>{roster ? <><strong>{roster.battle_tag}</strong> invited you to join their roster.</> : "Join your team and share your characters in one place."}</p>
        </div>
      </header>
      <section className="roster-invitation home-create invite-page-panel" aria-labelledby="invite-heading">
        {roster ? (
          <>
            <h2 id="invite-heading">Join the roster</h2>
            {error && <p className="login-error" role="alert">{error === "full" ? "This roster is full." : "This invitation is no longer valid."}</p>}
            {user ? (
              <>
                <p>Confirm that you want to join this roster.</p>
                <form action={joinRoster}>
                  <input type="hidden" name="token" value={token} />
                  <button className="roster-primary-action" type="submit">Join roster as {user.battleTag}</button>
                </form>
              </>
            ) : (
              <p>Sign in using the button in the header. You&apos;ll be returned here to join the roster.</p>
            )}
          </>
        ) : (
          <>
            <h2 id="invite-heading">Invalid invitation</h2>
            <p>This invitation link is invalid or no longer available.</p>
          </>
        )}
      </section>
    </main>
  );
}
