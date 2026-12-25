import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const webDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const project = "exposed-web-tools-local";
const passwordFile = join(webDirectory, ".env.local-sql-password");
const composeFile = join(webDirectory, "compose.local.yml");

export async function localPassword(path, volumeExists) {
  try {
    const password = (await readFile(path, "utf8")).trim();
    if (!/^Local1![0-9a-f]{64}$/.test(password)) {
      throw new Error("The local SQL password file is invalid. Restore the original file.");
    }
    return password;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (volumeExists) {
    throw new Error("The local SQL password file is missing, but the database volume exists. Restore the original password file.");
  }
  const password = `Local1!${randomBytes(32).toString("hex")}`;
  await writeFile(path, `${password}\n`, { flag: "wx", mode: 0o600 });
  return password;
}

function docker(args, options = {}) {
  const result = spawnSync("docker", args, { cwd: webDirectory, encoding: "utf8", ...options });
  if (result.error) throw new Error("Could not run Docker. Install Docker and start its engine.", { cause: result.error });
  if (result.status !== 0) throw new Error(`Docker command failed: docker ${args.join(" ")}`);
  return result.stdout;
}

async function prepareDatabase(sql, password) {
  const config = {
    server: "127.0.0.1",
    port: 1433,
    database: "master",
    user: "sa",
    password,
    connectionTimeout: 2000,
    options: { encrypt: true, trustServerCertificate: true },
  };
  const deadline = Date.now() + 180000;
  let lastError;
  while (Date.now() < deadline) {
    const pool = new sql.ConnectionPool(config);
    try {
      await pool.connect();
    } catch (error) {
      lastError = error;
      await delay(2000);
      continue;
    }
    try {
      await pool.request().query("IF DB_ID(N'rosters') IS NULL CREATE DATABASE [rosters]");
      return;
    } finally {
      await pool.close();
    }
  }
  throw new Error("SQL Server did not become ready. Check Docker logs, port 1433, and the saved password.", { cause: lastError });
}

async function main() {
  const require = createRequire(import.meta.url);
  let sql;
  let next;
  try {
    sql = (await import("mssql")).default;
    next = require.resolve("next/dist/bin/next");
  } catch (error) {
    if (error.code === "MODULE_NOT_FOUND" || error.code === "ERR_MODULE_NOT_FOUND") {
      throw new Error("Install the web dependencies first with npm ci.", { cause: error });
    }
    throw error;
  }

  const volumes = docker(["volume", "ls", "--format", "{{.Name}}"]).split(/\r?\n/);
  const password = await localPassword(passwordFile, volumes.includes(`${project}_sql-data`));
  docker(["compose", "-p", project, "-f", composeFile, "up", "-d"], {
    env: { ...process.env, MSSQL_SA_PASSWORD: password },
    stdio: "inherit",
  });
  console.log("Waiting for local SQL Server...");
  await prepareDatabase(sql, password);

  const child = spawn(process.execPath, [next, "dev", "--experimental-https"], {
    cwd: webDirectory,
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_AUTH: "connection-string",
      DATABASE_URL: `Server=127.0.0.1,1433;Database=rosters;User Id=sa;Password=${password};Encrypt=True;TrustServerCertificate=True`,
    },
  });
  child.on("error", (error) => {
    console.error("Could not start the Next.js development server:", error);
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    if (code !== null) process.exitCode = code;
    else if (signal !== "SIGINT" && signal !== "SIGTERM") process.exitCode = 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
