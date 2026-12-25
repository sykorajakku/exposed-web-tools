"use client";

import { usePathname } from "next/navigation";

export default function HeaderSignIn() {
  const pathname = usePathname();
  const href = pathname && pathname !== "/" ? `/login?next=${encodeURIComponent(pathname)}` : "/login";
  return <a className="header-action" href={href}>Sign in with Battle.net</a>;
}
