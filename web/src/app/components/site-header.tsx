import Image from "next/image";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import HeaderSignIn from "@/app/components/header-sign-in";

export default async function SiteHeader() {
  const user = await currentUser();
  const battleNetName = user?.battleTag.split("#", 1)[0];

  return (
    <header className="site-header">
      <div className="header-content">
        <Link className="brand" href="/" aria-label="Exposed Web Tools home">
          <Image src="/exposed-logo.webp" alt="" width={64} height={64} priority />
          <span className="brand-label">Web Tools</span>
        </Link>
        <div className="header-actions">
          {user ? (
            <div className="account-menu">
              <button className="header-action" type="button">
                <span className="header-account-name">{battleNetName}</span>
                <span className="account-menu-chevron" aria-hidden="true" />
              </button>
              <div className="account-menu-panel">
                <p className="account-menu-name">{user.battleTag}</p>
                <form action="/logout" method="post">
                  <button className="account-menu-logout" type="submit">Log out</button>
                </form>
              </div>
            </div>
          ) : (
            <HeaderSignIn />
          )}
        </div>
      </div>
    </header>
  );
}
