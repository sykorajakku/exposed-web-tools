import "server-only";

import { getIronSession } from "iron-session";
import { cookies } from "next/headers";
import * as oauth from "oauth4webapi";

const issuer = new URL("https://oauth.battle.net");
const sessionCookie = "exposed_session";
const transactionCookie = "exposed_oidc";

type UserSession = {
  user?: { sub: string; battleTag: string; accessToken?: string; expiresAt?: number };
};

type Transaction = {
  state?: string;
  nonce?: string;
  codeVerifier?: string;
  returnTo?: string;
};

function requiredSetting(name: string): string {
  const value = process.env[name];
  if (!value || value.startsWith("@Microsoft.KeyVault(")) {
    throw new Error(`Missing or unresolved ${name} configuration`);
  }
  return value;
}

export function appOrigin(): string {
  const url = new URL(requiredSetting("APP_ORIGIN"));
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && url.hostname === "localhost"))
  ) {
    throw new Error("APP_ORIGIN must be an HTTPS origin or localhost");
  }
  return url.origin;
}

function sessionOptions(cookieName: string, ttl: number) {
  return {
    cookieName,
    password: requiredSetting("SESSION_SECRET"),
    ttl,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: appOrigin().startsWith("https:"),
      path: "/",
    },
  };
}

export async function getUserSession() {
  return getIronSession<UserSession>(
    await cookies(),
    sessionOptions(sessionCookie, 8 * 60 * 60),
  );
}

export async function currentUser() {
  if (!(await cookies()).has(sessionCookie)) return undefined;
  return (await getUserSession()).user;
}

export function hasProfileAuthorization(user: NonNullable<UserSession["user"]>) {
  return Boolean(user.accessToken && user.expiresAt && user.expiresAt > Date.now());
}

export function safeReturnTo(value: string | null | undefined) {
  return value && (
    /^\/invite\/[a-f0-9]{64}$/.test(value) ||
    /^\/rosters\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/characters$/i.test(value)
  ) ? value : "/";
}

export async function getTransaction() {
  return getIronSession<Transaction>(
    await cookies(),
    sessionOptions(transactionCookie, 10 * 60),
  );
}

export async function oidcConfiguration() {
  const client: oauth.Client = { client_id: requiredSetting("BLIZZARD_CLIENT_ID") };
  const clientAuth = oauth.ClientSecretBasic(requiredSetting("BLIZZARD_CLIENT_SECRET"));
  const as = await oauth
    .discoveryRequest(issuer)
    .then((response) => oauth.processDiscoveryResponse(issuer, response));
  return { as, client, clientAuth, redirectUri: `${appOrigin()}/callback` };
}
