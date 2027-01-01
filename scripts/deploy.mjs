import { destination, verifyOwnerBuild } from "./owner-target.mjs";
import { verifySharing } from "./verify-sharing.mjs";
import {
  COMPOSER_LIMIT_MS,
  timingReporter,
  createReleaseRun,
} from "../lib/delivery/release-timing.mjs";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
const issueToken = process.env.GUESTBOOK_ISSUES_TOKEN;
delete process.env.GUESTBOOK_ISSUES_TOKEN;
const git = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (git(["status", "--porcelain"]))
  throw new Error("Commit reviewed source before release");
if (
  git(["branch", "--show-current"]) !== "main" ||
  git(["rev-parse", "HEAD"]) !== git(["rev-parse", "origin/main"])
)
  throw new Error("Production requires exact reviewed pushed main");
// Bind verification and upload to this candidate, never a newly read post-build SHA.
const sha = git(["rev-parse", "HEAD"]);
const root = realpathSync(".");
const remote = git(["remote", "get-url", "origin"]);
const targetConfig = readFileSync("wrangler.jsonc");
const config = JSON.parse(targetConfig);
const { account_id: accountId, d1_databases: databases } = config;
const target = destination(process.argv.slice(2), config, remote);
const { repo, origin } = target;
const [db] = databases;
if (
  databases.length !== 1 ||
  db.binding !== "DB" ||
  (!target.owner && db.database_name !== "composer-guestbook") ||
  !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(db.database_id) ||
  db.migrations_dir !== "migrations" ||
  !/^[a-f0-9]{32}$/.test(accountId) ||
  (process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.CLOUDFLARE_ACCOUNT_ID !== accountId)
)
  throw Error("Check the reviewed Guestbook account and D1 target.");
const objectFormat = git(["rev-parse", "--show-object-format"]);
const files = git(["ls-tree", "-r", "-z", sha])
  .split("\0")
  .filter(Boolean)
  .map((entry) => {
    const match = /^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$/.exec(entry);
    if (!match)
      throw new Error("Release source must contain regular tracked files");
    return { mode: match[1], hash: match[2], path: resolve(root, match[3]) };
  });
// Compare actual bytes with the captured Git tree, including assume-unchanged and
// skip-worktree files that status alone can miss. Config is also pinned explicitly.
const unchanged = () => {
  try {
    if (
      git(["status", "--porcelain"]) ||
      git(["branch", "--show-current"]) !== "main" ||
      git(["rev-parse", "HEAD"]) !== sha ||
      git(["rev-parse", "refs/remotes/origin/main"]) !== sha ||
      git(["remote", "get-url", "origin"]) !== remote ||
      !readFileSync("wrangler.jsonc").equals(targetConfig)
    )
      throw new Error("Source or target identity changed");
    target.recheck?.();
    if (
      target.owner &&
      !target.checkOnly &&
      git(["ls-remote", "--exit-code", "origin", "refs/heads/main"]) !==
        sha + "\trefs/heads/main"
    )
      throw Error("Owner main does not match the selected revision.");
    for (const file of files) {
      const stat = lstatSync(file.path);
      if (
        !stat.isFile() ||
        realpathSync(file.path) !== file.path ||
        Boolean(stat.mode & 0o111) !== (file.mode === "100755")
      )
        throw new Error("Tracked file type changed");
      const bytes = readFileSync(file.path);
      const hash = createHash(objectFormat)
        .update(`blob ${bytes.length}\0`)
        .update(bytes)
        .digest("hex");
      if (hash !== file.hash) throw new Error("Tracked source bytes changed");
    }
  } catch (cause) {
    throw new Error(
      "The reviewed workspace changed during release verification.",
      { cause },
    );
  }
};
if (target.checkOnly) {
  unchanged();
  console.log(
    JSON.stringify({
      status: "owner-target-checked",
      app: "guestbook",
      repo,
      origin,
      revision: sha,
      remoteChecked: false,
      deployed: false,
    }),
  );
  process.exit(0);
}
const release = createReleaseRun({
  repo,
  project: "guestbook",
  sha,
  kind: "worker-d1-r2",
  releasePath: "scripts/deploy.mjs",
  github: target.owner ? null : timingReporter({ repo, token: issueToken }),
  receiptDir: target.owner ? ".release/owner-timing" : ".release/timing",
  targetMs: COMPOSER_LIMIT_MS,
  limitMs: COMPOSER_LIMIT_MS,
  firstEditAt: process.env.GUESTBOOK_FIRST_EDIT_AT,
});
let phase = "reviewed source";
const stage = (name, work) => {
  phase = name;
  return release.stage(name, work);
};
function run(name, args) {
  return stage(
    name,
    () =>
      new Promise((resolve, reject) => {
        const child = spawn("pnpm", args, {
          stdio: "inherit",
          env: {
            ...process.env,
            CLOUDFLARE_ACCOUNT_ID: accountId,
            GUESTBOOK_REVIEWED_SHA: sha,
          },
        });
        child.once("error", reject);
        child.once("close", (code, signal) =>
          code === 0
            ? resolve()
            : reject(new Error(name + " failed (" + (signal || code) + ")")),
        );
      }),
  );
}
let uploaded = false;
try {
  const retry = await release.flushPending();
  if (retry.remaining)
    console.error(
      target.owner
        ? "Review local delivery alerts in .release/owner-timing/pending."
        : "Delivery SLA alert pending. Retry with pnpm release:watchdog --retry-pending.",
    );
  await stage("reviewed source", unchanged);
  await run("qualification", ["check"]);
  // The full check already enforced generated source parity and types.
  await stage("source before build", unchanged);
  await run("Worker dry run", ["build:worker"]);
  await stage("source before migration", unchanged);
  if (target.owner)
    await stage("owner build target", () => verifyOwnerBuild(config));
  // Apply only this reviewed app's forward migrations to the explicit root DB.
  // A failed migration aborts here; source changes during it must stop upload too.
  // cf takes an ID and defaults to remote access. Keep the production
  // command here, separate from all local development and tests.
  await run("forward D1 migrations", [
    "cf",
    "d1",
    "migrations",
    "apply",
    db.database_id,
    "--dir",
    db.migrations_dir,
    "--mode",
    "production",
  ]);
  await stage("source before upload", unchanged);
  await run("production upload", [
    "cf",
    "deploy",
    "--no-provision",
    "--mode",
    "production",
  ]);
  uploaded = true;
  await stage("exact live source", async () => {
    let verified = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      try {
        const response = await fetch(origin + "/build.json", {
          cache: "no-store",
          redirect: "error",
          headers: { "User-Agent": "Mozilla/5.0 (AppComposer verification)" },
          signal: AbortSignal.timeout(10000),
        });
        const build = response.ok && (await response.json());
        if (
          build.revision === sha &&
          (!target.owner ||
            (build.app === "guestbook" &&
              build.resourceAccount === accountId &&
              build.resourceEnvironment === "production" &&
              build.resourcesEnabled === true))
        ) {
          verified = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    if (!verified) throw new Error("Live source identity did not converge");
  });
  await stage("live sharing assets", async () => {
    // Assets can briefly 404 while a new deployment propagates to the edge. Retry the
    // sharing probe so a slow asset upload cannot look like a broken social card.
    let sharingVerified = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        await verifySharing(origin);
        sharingVerified = true;
        break;
      } catch (error) {
        if (attempt === 7) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    if (!sharingVerified) throw new Error("Live sharing card did not converge");
  });
  const receipt = await release.finish({ target: origin, liveRevision: sha });
  console.log(
    "Verified live guestbook " + sha,
    "guard",
    receipt.status,
    "first edit to live",
    receipt.notes.firstEditStatus,
    receipt.totalMs + "ms",
    receipt.runId,
  );
} catch (error) {
  // Keep provider diagnostics and guest data out of the receipt and issue.
  await release.fail(new Error("Failed stage: " + phase), {
    target: uploaded ? origin : null,
  });
  throw error;
}
