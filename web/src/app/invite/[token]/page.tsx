import { currentUser } from "@/lib/auth";
import { joinRoster } from "@/app/actions";

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const user = await currentUser();
  if (!/^[a-f0-9]{64}$/.test(token)) return <main className="page-content"><p>Invalid invitation.</p></main>;
  return (
    <main className="page-content">
      <h1>Roster invitation</h1>
      {error && <p role="alert">{error === "full" ? "This roster is full." : "This invitation is no longer valid."}</p>}
      {user ? (
        <form action={joinRoster}>
          <input type="hidden" name="token" value={token} />
          <button type="submit">Join roster as {user.battleTag}</button>
        </form>
      ) : (
        <a href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>Sign in to join</a>
      )}
    </main>
  );
}
