import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const mocks = {
  "@/lib/auth": "export function appOrigin() { return 'https://localhost:3000'; } export async function getUserSession() { return globalThis.logoutTestSession; }",
  "next/server": "export const NextResponse = { redirect: (url, status) => Response.redirect(url, status) };",
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in mocks) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { POST } = await import("../src/app/logout/route.ts");
hooks.deregister();

test("logout accepts the configured origin and no-referrer same-origin form submissions", async () => {
  let destroyed = 0;
  globalThis.logoutTestSession = { destroy: () => { destroyed++; } };
  for (const headers of [
    { origin: "https://localhost:3000" },
    { origin: "null", "sec-fetch-site": "same-origin" },
  ]) {
    const response = await POST(new Request("https://localhost:3000/logout", { method: "POST", headers }));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "https://localhost:3000/");
  }
  assert.equal(destroyed, 2);
});

test("logout rejects cross-site, unknown and mismatched origins", async () => {
  let destroyed = 0;
  globalThis.logoutTestSession = { destroy: () => { destroyed++; } };
  for (const headers of [
    { origin: "null", "sec-fetch-site": "cross-site" },
    { origin: "null", "sec-fetch-site": "same-site" },
    { origin: "null" },
    { "sec-fetch-site": "same-origin" },
    { origin: "https://other.example", "sec-fetch-site": "same-origin" },
  ]) {
    const response = await POST(new Request("https://localhost:3000/logout", { method: "POST", headers }));
    assert.equal(response.status, 403);
  }
  assert.equal(destroyed, 0);
});
