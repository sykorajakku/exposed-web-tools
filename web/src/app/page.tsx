import { currentUser } from "@/lib/auth";
import Image from "next/image";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ login?: string }>;
}) {
  const user = await currentUser();
  const { login } = await searchParams;
  const battleNetName = user?.battleTag.split("#", 1)[0];
  return (
    <>
      <header className="site-header">
        <div className="header-content">
          <div className="brand">
            <Image
              src="/exposed-logo.webp"
              alt="Exposed logo"
              width={64}
              height={64}
              priority
            />
            <span className="brand-label">Web Tools</span>
          </div>
          <div className="header-actions">
            {user ? (
              <div className="account-menu">
                <button className="header-action" type="button">
                  {battleNetName}
                  <span className="account-menu-chevron" aria-hidden="true" />
                </button>
                <div className="account-menu-panel">
                  <p className="account-menu-name">{user.battleTag}</p>
                  <form action="/logout" method="post">
                    <button className="account-menu-logout" type="submit">
                      Log out
                    </button>
                  </form>
                </div>
              </div>
            ) : (
              <a className="header-action" href="/login">
                Sign in with Battle.net
              </a>
            )}
          </div>
        </div>
      </header>
      <main className="page-content">
        {login === "failed" && (
          <p className="login-error" role="alert">
            Login failed. Please try again.
          </p>
        )}
      </main>
    </>
  );
}
