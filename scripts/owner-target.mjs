// The destination record is a separate input to review against the tracked
// production configuration. It never supplies credentials or rewrites config.
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { resolve, sep } from "node:path";

const upstream = "loftwah/app-composer-guestbook";
const sameRemote = (remote, repo) =>
  [
    "https://github.com/" + repo,
    "https://github.com/" + repo + ".git",
    "git@github.com:" + repo + ".git",
    "ssh://git@github.com/" + repo + ".git",
  ].includes(remote);
const exact = (value, keys) =>
  value && isDeepStrictEqual(Object.keys(value).sort(), keys.sort());
const name = (value) =>
  typeof value === "string" && /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(value);
function host(value) {
  const url = typeof value === "string" && URL.parse(value);
  if (!url) throw Error("Choose a valid HTTPS custom domain.");
  const labels = url.hostname.split(".");
  if (
    value !== "https://" + url.hostname ||
    labels.length < 2 ||
    url.hostname.length > 253 ||
    !labels.every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ||
    !/^[a-z]{2,63}$/.test(labels.at(-1)) ||
    /(^|\.)(loftwah\.com|workers\.dev|localhost|invalid|example|local|example\.(com|net|org))$/.test(
      url.hostname,
    )
  )
    throw Error("Review the HTTPS custom domain.");
  return url.hostname;
}
export function validateOwner(target, config, remote, env) {
  if (
    !exact(target, [
      "version",
      "app",
      "repository",
      "accountId",
      "worker",
      "publicOrigin",
      "database",
      "bucket",
      "composerOrigin",
    ]) ||
    target.version !== 1 ||
    target.app !== "guestbook" ||
    !exact(target.database, ["id", "name"])
  )
    throw Error("Choose a version 1 Guestbook target.");
  const {
    repository,
    accountId,
    worker,
    publicOrigin,
    database,
    bucket,
    composerOrigin,
  } = target;
  const repo =
    typeof repository === "string" &&
    /^https:\/\/github\.com\/([a-zA-Z0-9][A-Za-z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100})$/.exec(
      repository,
    )?.[1];
  if (
    !repo ||
    /(?:\.git|\/\.{1,2})$/i.test(repo) ||
    repo.toLowerCase() === upstream ||
    !sameRemote(remote, repo)
  )
    throw Error("Check the owner repository and origin remote.");
  const domain = host(publicOrigin);
  host(composerOrigin);
  if (
    publicOrigin === composerOrigin ||
    !name(worker) ||
    ["composer-guestbook", "composer-showcase", "app-composer"].includes(
      worker,
    ) ||
    !name(bucket) ||
    ["composer-guestbook-photos", "app-composer-media"].includes(bucket) ||
    !name(database.name) ||
    ["composer-guestbook", "composer-showcase", "app-composer-emdash"].includes(
      database.name,
    ) ||
    typeof database.id !== "string" ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(database.id) ||
    [
      "1b7862f8-35ca-46cc-a37d-e21142f81e21",
      "c366203f-d880-4afc-a78e-d3e607146469",
      "1b2b29c8-4109-4a5f-901a-befc91173bc5",
    ].includes(database.id) ||
    /^0+$/.test(database.id.replaceAll("-", "")) ||
    typeof accountId !== "string" ||
    !/^[a-f0-9]{32}$/.test(accountId) ||
    /^0+$/.test(accountId) ||
    [env.CLOUDFLARE_ACCOUNT_ID, env.CF_ACCOUNT_ID].some(
      (v) => v && v !== accountId,
    ) ||
    env.CLOUDFLARE_API_BASE_URL ||
    env.CLOUDFLARE_ENV
  )
    throw Error("Review the owner account, Worker, domains and storage.");
  if (
    config.name !== worker ||
    config.account_id !== accountId ||
    config.workers_dev !== false ||
    config.preview_urls !== false ||
    !isDeepStrictEqual(config.routes, [
      { pattern: domain, custom_domain: true },
    ]) ||
    !isDeepStrictEqual(config.d1_databases, [
      {
        binding: "DB",
        database_name: database.name,
        database_id: database.id,
        migrations_dir: "migrations",
      },
    ]) ||
    !isDeepStrictEqual(config.r2_buckets, [
      { binding: "MEDIA", bucket_name: bucket },
    ]) ||
    !isDeepStrictEqual(config.services ?? [], []) ||
    !isDeepStrictEqual(config.vars, {
      PUBLIC_ORIGIN: publicOrigin,
      RESOURCE_ACCOUNT_ID: accountId,
      RESOURCE_ENVIRONMENT: "production",
      MEMBER_ISSUER: composerOrigin,
      OWNER_STUDIO_URL:
        composerOrigin +
        "/_emdash/admin/plugins/composer-miniapps/apps?app=guestbook",
    })
  )
    throw Error(
      "Guestbook production bindings must match the reviewed owner target.",
    );
  return { repo, origin: publicOrigin };
}
export function destination(args, config, remote) {
  if (args.length === 0) {
    if (!sameRemote(remote, upstream))
      throw Error("A separate installation requires --owner-target FILE.");
    return { repo: upstream, origin: "https://guestbook.loftwah.com" };
  }
  if (
    args.length !== 2 ||
    !["--owner-target", "--check-owner-target"].includes(args[0])
  )
    throw Error("Expected --owner-target FILE or --check-owner-target FILE.");
  const path = resolve(args[1]);
  const read = () => {
    const stat = lstatSync(path);
    if (
      !stat.isFile() ||
      stat.size > 8192 ||
      realpathSync(path).startsWith(realpathSync(".") + sep)
    )
      throw Error("Keep the owner record outside the checkout.");
    return readFileSync(path, "utf8");
  };
  const raw = read();
  let target;
  try {
    target = JSON.parse(raw);
  } catch {
    throw Error("Cannot read the owner target JSON.");
  }
  return {
    ...validateOwner(target, config, remote, process.env),
    owner: true,
    checkOnly: args[0] === "--check-owner-target",
    recheck() {
      if (read() !== raw) throw Error("Owner record changed.");
    },
  };
}

// Confirm what cf actually built before allowing the first remote mutation.
export function verifyOwnerBuild(config) {
  const dir = ".cloudflare/output/v1/";
  const output = JSON.parse(readFileSync(dir + "config.json", "utf8"));
  const worker = JSON.parse(
    readFileSync(dir + "workers/default/worker.config.json", "utf8"),
  );
  const [db] = config.d1_databases;
  const env = Object.fromEntries(
    Object.entries(config.vars).map(([key, value]) => [
      key,
      { type: "text", value },
    ]),
  );
  if (
    output.settings?.accountId !== config.account_id ||
    worker.name !== config.name ||
    worker.workersDev !== false ||
    worker.previewUrls !== false ||
    !isDeepStrictEqual(worker.domains, [config.routes[0].pattern]) ||
    !isDeepStrictEqual(worker.env, {
      ...env,
      ASSETS: { type: "assets" },
      DB: { type: "d1", name: db.database_name, id: db.database_id },
      MEDIA: { type: "r2", name: config.r2_buckets[0].bucket_name },
    })
  )
    throw Error(
      "Guestbook dry run does not match the reviewed owner bindings.",
    );
}
