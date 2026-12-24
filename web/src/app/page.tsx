import { currentUser } from "@/lib/auth";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ login?: string }>;
}) {
  const user = await currentUser();
  const { login } = await searchParams;
  return (
    <main>
      <h1>Exposed Web Tools</h1>
      {login === "failed" && <p role="alert">Login failed. Please try again.</p>}
      {user ? (
        <>
          <p>Signed in as {user.battleTag}</p>
          <form action="/logout" method="post">
            <button type="submit">Sign out</button>
          </form>
        </>
      ) : (
        <a href="/login">Sign in with Battle.net</a>
      )}
    </main>
  );
}
