// Starts a real PostgreSQL server for local development, stored in server/.pgdata.
// No system install or admin rights needed. Stop it with Ctrl+C.
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const databaseDir = path.resolve(here, "..", ".pgdata");
const DB_NAME = "seat_booking";

const pg = new EmbeddedPostgres({
  databaseDir,
  port: 54329,
  user: "postgres",
  password: "postgres",
  persistent: true,
  autoRehydrateSymlinks: true,
  onLog: () => {},
  onError: (e) => console.error("[postgres]", e?.toString?.() ?? e),
});

const firstRun = !fs.existsSync(path.join(databaseDir, "PG_VERSION"));
if (firstRun) {
  console.log("Creating a new database cluster in", databaseDir);
  await pg.initialise();
}

await pg.start();

if (firstRun) {
  await pg.createDatabase(DB_NAME);
}

console.log(`PostgreSQL ready on port 54329 (database "${DB_NAME}")`);

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Keep the process alive while Postgres runs.
setInterval(() => {}, 1 << 30);
