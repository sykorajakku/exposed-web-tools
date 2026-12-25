import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const pageUrl = new URL("../src/app/invite/[token]/page.tsx", import.meta.url).href;
const mocks = {
  "@/lib/auth": "export function appOrigin() { return 'https://example.test'; } export async function currentUser() { return globalThis.invitePageTestUser; }",
  "@/app/actions": "export async function joinRoster() {}",
  "@/lib/db": "export async function database() { return globalThis.invitePageTestDb; }",
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in mocks) {
      return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && fileURLToPath(url) === fileURLToPath(pageUrl)) {
      const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      }).outputText;
      return { format: "module", source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { default: InvitePage, generateMetadata } = await import(pageUrl);
hooks.deregister();

const roster = { name: "Friday Raiders", battle_tag: "Owner#1234" };
let queries = [];
globalThis.invitePageTestDb = {
  async query(sql, values) {
    queries.push({ sql, values });
    return { rows: values[0] === "a".repeat(64) || values[0] === "b".repeat(64) ? [roster] : [] };
  },
};

function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object") return [];
  return [node, ...elements(node.props?.children)];
}

function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node === "string" || typeof node === "number") return String(node);
  return node?.props ? text(node.props.children) : "";
}

async function page(token, user, error) {
  globalThis.invitePageTestUser = user;
  return InvitePage({ params: Promise.resolve({ token }), searchParams: Promise.resolve({ error }) });
}

test("signed-out invitation directs users to header sign-in without another button", async () => {
  const tree = await page("a".repeat(64), undefined);
  assert.match(text(tree), /Join Friday Raiders/);
  assert.match(text(tree), /Owner#1234 invited you/);
  assert.match(text(tree), /Sign in using the button in the header/);
  assert.match(text(tree), /returned here to join the roster/);
  assert.equal(elements(tree).some((element) => element.type === "a" || element.type === "button"), false);
});

test("signed-in users can still submit a valid invitation", async () => {
  const token = "b".repeat(64);
  const tree = await page(token, { battleTag: "Player#1" });
  const nodes = elements(tree);
  assert.match(text(tree), /Owner#1234 invited you/);
  assert.equal(nodes.find((element) => element.type === "input").props.value, token);
  assert.match(text(nodes.find((element) => element.type === "button")), /Join roster as Player#1/);
  assert.equal(typeof nodes.find((element) => element.type === "form").props.action, "function");
});

test("invalid, revoked and full invitations show their errors", async () => {
  queries = [];
  const invalid = await page("invalid", undefined);
  assert.match(text(invalid), /Invalid invitation/);
  assert.equal(queries.length, 0);
  assert.equal(elements(invalid).some((element) => element.type === "form"), false);
  const revoked = await page("c".repeat(64), undefined);
  assert.match(text(revoked), /Invalid invitation/);
  assert.doesNotMatch(text(revoked), /Friday Raiders|Owner#1234/);
  assert.equal(elements(revoked).some((element) => element.type === "form"), false);
  const full = await page("a".repeat(64), { battleTag: "Player#1" }, "full");
  assert.match(text(elements(full).find((element) => element.props?.role === "alert")), /roster is full/);
});

test("preview metadata uses the active invitation and hides details for revoked links", async () => {
  queries = [];
  const token = "a".repeat(64);
  const metadata = await generateMetadata({ params: Promise.resolve({ token }) });
  assert.equal(metadata.title, "Join Friday Raiders");
  assert.match(metadata.description, /Owner#1234.*Friday Raiders/);
  assert.equal(metadata.openGraph.title, metadata.title);
  assert.equal(metadata.openGraph.description, metadata.description);
  assert.equal(metadata.twitter.description, metadata.description);
  const image = new URL(metadata.openGraph.images[0].url);
  assert.equal(image.origin, "https://example.test");
  assert.equal(metadata.twitter.images[0], image.href);
  assert.equal(metadata.icons.icon.url, image.pathname);
  const png = readFileSync(new URL(`../public${image.pathname}`, import.meta.url));
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), metadata.openGraph.images[0].width);
  assert.equal(png.readUInt32BE(20), metadata.openGraph.images[0].height);
  assert.deepEqual(metadata.robots, { index: false, follow: false });
  assert.deepEqual(queries[0].values, [token]);
  assert.match(queries[0].sql, /m\.user_id = r\.owner_id/);
  assert.match(queries[0].sql, /r\.invite_token = @p1/);

  const revoked = await generateMetadata({ params: Promise.resolve({ token: "c".repeat(64) }) });
  assert.equal(revoked.title, "Invitation unavailable");
  assert.doesNotMatch(JSON.stringify(revoked), /Friday Raiders|Owner#1234/);
});
