import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localPassword } from "../scripts/dev-local.mjs";

test("local SQL password is generated once and reused", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "roster-sql-password-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "password");
  const password = await localPassword(path, false);
  assert.match(password, /^Local1![0-9a-f]{64}$/);
  assert.equal((await readFile(path, "utf8")).trim(), password);
  assert.equal(await localPassword(path, true), password);
});

test("missing or invalid passwords do not overwrite existing database credentials", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "roster-sql-password-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "password");
  await assert.rejects(localPassword(path, true), /password file is missing/);
  await writeFile(path, "invalid");
  await assert.rejects(localPassword(path, false), /password file is invalid/);
  assert.equal(await readFile(path, "utf8"), "invalid");
});
