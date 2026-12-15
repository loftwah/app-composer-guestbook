// Local dev uses the production binding names with cf's local simulation.
// Never forward arbitrary CLI flags to the database command.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const [db] = config.d1_databases;
const run = (args) =>
  execFileSync("pnpm", ["exec", "cf", ...args], { stdio: "inherit" });
run([
  "d1",
  "migrations",
  "apply",
  db.database_id,
  "--dir",
  db.migrations_dir,
  "--mode",
  "production",
  "--local",
]);
run(["dev", "--mode", "production"]);
