import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";

const componentUrl = new URL("../src/app/components/header-sign-in.tsx", import.meta.url).href;
const authUrl = new URL("../src/lib/auth.ts", import.meta.url).href;
const mocks = {
  "server-only": "",
  "next/headers": "export async function cookies() { throw new Error('Unexpected cookies access'); }",
  "next/navigation": "export function usePathname() { return globalThis.headerLoginTest.pathname; }",
  "next/server": "export const NextResponse = { redirect: (url) => Response.redirect(url) };",
  "@/lib/auth": `
    export { safeReturnTo } from ${JSON.stringify(authUrl)};
    export function appOrigin() { return 'https://localhost:3000'; }
    export async function getTransaction() { return globalThis.headerLoginTest.transaction; }
    export async function getUserSession() { return globalThis.headerLoginTest.session; }
    export async function oidcConfiguration() {
      return { as: { authorization_endpoint: 'https://oauth.example/authorize' }, client: { client_id: 'test' }, redirectUri: 'https://localhost:3000/callback' };
    }
  `,
  "oauth4webapi": `
    export function generateRandomState() { return 'state'; }
    export function generateRandomNonce() { return 'nonce'; }
    export function generateRandomCodeVerifier() { return 'verifier'; }
    export async function calculatePKCECodeChallenge() { return 'challenge'; }
    export function validateAuthResponse() { return {}; }
    export async function authorizationCodeGrantRequest() { return {}; }
    export async function processAuthorizationCodeResponse() { return { access_token: 'token', expires_in: 60 }; }
    export async function validateApplicationLevelSignature() {}
    export function getValidatedIdTokenClaims() { return { sub: 'user' }; }
    export async function userInfoRequest() { return {}; }
    export async function processUserInfoResponse() { return { battletag: 'User#1' }; }
  `,
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in mocks) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === componentUrl) {
      const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      }).outputText;
      return { format: "module", source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { default: HeaderSignIn } = await import(componentUrl);
const { GET: login } = await import("../src/app/login/route.ts");
const { GET: callback } = await import("../src/app/callback/route.ts");
hooks.deregister();

function setup(pathname) {
  globalThis.headerLoginTest = {
    pathname,
    transaction: { async save() {}, destroy() {} },
    session: { async save() {} },
  };
}

test("header sign-in returns to the invitation after authentication", async () => {
  const invite = `/invite/${"a".repeat(64)}`;
  setup(invite);
  const href = HeaderSignIn().props.href;
  assert.equal(new URL(href, "https://localhost:3000").searchParams.get("next"), invite);
  const authorization = await login(new Request(new URL(href, "https://localhost:3000")));
  assert.equal(new URL(authorization.headers.get("location")).origin, "https://oauth.example");
  const response = await callback(new Request("https://localhost:3000/callback?code=code&state=state"));
  assert.equal(response.headers.get("location"), `https://localhost:3000${invite}`);
  assert.equal(globalThis.headerLoginTest.session.user.sub, "user");
});

test("header login remains at home and rejects untrusted return paths", async () => {
  setup("/");
  assert.equal(HeaderSignIn().props.href, "/login");
  for (const path of ["https://attacker.example", "//attacker.example", `/invite/${"a".repeat(64)}/extra`]) {
    setup(path);
    await login(new Request(new URL(HeaderSignIn().props.href, "https://localhost:3000")));
    const response = await callback(new Request("https://localhost:3000/callback?code=code&state=state"));
    assert.equal(response.headers.get("location"), "https://localhost:3000/");
  }
});
