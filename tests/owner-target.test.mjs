import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateOwner } from "../scripts/owner-target.mjs";
const owner = {
  version: 1,
  app: "guestbook",
  repository: "https://github.com/fictional/pier",
  accountId: "a".repeat(32),
  worker: "pier-guestbook",
  publicOrigin: "https://guest.pier.test",
  database: {
    name: "pier-records",
    id: "12345678-1234-4234-8234-123456789abc",
  },
  bucket: "pier-photos",
  composerOrigin: "https://studio.pier.test",
};
const config = JSON.parse(
  readFileSync(new URL("../wrangler.jsonc", import.meta.url)),
);
Object.assign(config, {
  name: owner.worker,
  account_id: owner.accountId,
  workers_dev: false,
  routes: [{ pattern: "guest.pier.test", custom_domain: true }],
  vars: {
    PUBLIC_ORIGIN: owner.publicOrigin,
    RESOURCE_ACCOUNT_ID: owner.accountId,
    RESOURCE_ENVIRONMENT: "production",
    MEMBER_ISSUER: owner.composerOrigin,
    OWNER_STUDIO_URL:
      owner.composerOrigin +
      "/_emdash/admin/plugins/composer-miniapps/apps?app=guestbook",
  },
  r2_buckets: [{ binding: "MEDIA", bucket_name: owner.bucket }],
  d1_databases: [
    {
      binding: "DB",
      database_name: owner.database.name,
      database_id: owner.database.id,
      migrations_dir: "migrations",
    },
  ],
});
const remote = owner.repository + ".git";
test("Guestbook requires the entire owner target and exact production bindings", () => {
  assert.equal(
    validateOwner(owner, config, "git@github.com:fictional/pier.git", {})
      .origin,
    owner.publicOrigin,
  );
  for (const edit of [
    { version: 2 },
    { app: "showcase" },
    { credential: "fictional" },
    { bucket: "composer-guestbook-photos" },
    { composerOrigin: owner.publicOrigin },
    { publicOrigin: "https://guest.pier.test/" },
    { publicOrigin: "https://guestbook.loftwah.com" },
    { publicOrigin: "https://guest.pier.test:8443" },
    { publicOrigin: "https://user@guest.pier.test" },
    {
      database: {
        ...owner.database,
        id: "1b7862f8-35ca-46cc-a37d-e21142f81e21",
      },
    },
  ]) {
    assert.throws(() =>
      validateOwner({ ...owner, ...edit }, config, remote, {}),
    );
  }
  for (const edit of [
    { name: "other" },
    { account_id: "b".repeat(32) },
    { workers_dev: true },
    { preview_urls: true },
    { services: [{}] },
    { r2_buckets: [] },
    {
      d1_databases: [
        {
          ...config.d1_databases[0],
          database_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        },
      ],
    },
    { routes: [{ pattern: "other.test", custom_domain: true }] },
    { vars: { ...config.vars, OPEN_MESSAGE_INVITATION: "old" } },
    { vars: { ...config.vars, MEMBER_ISSUER: "https://composer.loftwah.com" } },
  ]) {
    assert.throws(() =>
      validateOwner(owner, { ...config, ...edit }, remote, {}),
    );
  }
  assert.throws(() =>
    validateOwner(owner, config, remote, {
      CLOUDFLARE_ACCOUNT_ID: "b".repeat(32),
    }),
  );
  assert.throws(() => validateOwner(owner, config, remote + "-other", {}));
});

test("real release entry checks the selected owner, migrates before uploading and verifies only that site", (t) => {
  const base = mkdtempSync(join(tmpdir(), "guest-owner-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const cwd = join(base, "repo"),
    file = join(base, "target.json"),
    log = join(base, "calls");
  const env = {
    PATH: base + ":" + process.env.PATH,
    HOME: base,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    TARGET: file,
    LOG: log,
  };
  for (const sub of ["scripts", "lib/delivery"])
    mkdirSync(join(cwd, sub), { recursive: true });
  for (const item of [
    "scripts/deploy.mjs",
    "scripts/verify-sharing.mjs",
    "scripts/owner-target.mjs",
    "lib/delivery/release-timing.mjs",
  ])
    copyFileSync(new URL("../" + item, import.meta.url), join(cwd, item));
  writeFileSync(join(cwd, "wrangler.jsonc"), JSON.stringify(config));
  writeFileSync(join(cwd, ".gitignore"), ".release/\n.cloudflare/\n");
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  git("init", "-b", "main");
  git("remote", "add", "origin", remote);
  git("add", ".");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-m",
    "Owner",
  );
  const sha = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", sha);
  writeFileSync(
    join(base, "git"),
    `#!/bin/sh
if [ "$1" = ls-remote ]; then
 echo remote >> "$LOG"
 printf '%s\\trefs/heads/main\\n' "$REMOTE_SHA"
 exit 0
fi
exec "${execFileSync("which", ["git"], { encoding: "utf8" }).trim()}" "$@"
`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(base, "pnpm"),
    `#!/bin/sh
echo "$CLOUDFLARE_ACCOUNT_ID $*" >> "$LOG"
if [ "$1" = build:worker ] && [ "$ACTION" = drift ]; then echo " " >> "$TARGET"; fi
if [ "$2" = d1 ] && [ "$ACTION" = fail ]; then exit 17; fi
`,
    { mode: 0o755 },
  );
  const output = join(cwd, ".cloudflare/output/v1");
  mkdirSync(join(output, "workers/default"), { recursive: true });
  writeFileSync(
    join(output, "config.json"),
    JSON.stringify({ settings: { accountId: owner.accountId } }),
  );
  const preload = join(base, "fixture.mjs");
  writeFileSync(
    preload,
    `import {appendFileSync,readFileSync} from 'node:fs';
const {publicOrigin,accountId}=JSON.parse(readFileSync(process.env.TARGET));
const title='Pier',image=publicOrigin+'/image.jpg';
const html='<title>Pier</title>'+Object.entries({description:title,'og:title':title,'twitter:title':title,'og:description':title,'twitter:description':title,'twitter:card':'summary_large_image','og:image':image,'twitter:image':image,'og:image:alt':title,'twitter:image:alt':title}).map(([name,v])=>'<meta name="'+name+'" content="'+v+'">').join('');
const timers=setTimeout;
globalThis.setTimeout=(fn,ms,...args)=>timers(fn,ms===1500||ms===2500?0:ms,...args);
globalThis.fetch=async(url,options)=>{
 appendFileSync(process.env.LOG,String(url)+' '+options.redirect+'\\n');
 if(String(url)===publicOrigin+'/build.json'){
  if(process.env.ACTION==='redirect')return Response.redirect('https://wrong.test/');
  return Response.json({revision:process.env.REMOTE_SHA,app:'guestbook',resourceAccount:accountId,resourcesEnabled:true,resourceEnvironment:'production'});
 }
 if(String(url)===publicOrigin+'/')return new Response(html,{headers:{'content-type':'text/html'}});
 if(String(url)===image)return new Response(readFileSync(${JSON.stringify(new URL("../public/brand/herethere-share-20261018.jpg", import.meta.url).pathname)}),{headers:{'content-type':'image/jpeg'}});
 throw Error('Unexpected request');
};`,
  );
  function run(action, args = ["--owner-target", file], target = owner) {
    writeFileSync(
      join(output, "workers/default/worker.config.json"),
      JSON.stringify({
        name: owner.worker,
        workersDev: false,
        previewUrls: false,
        domains: ["guest.pier.test"],
        env: {
          ...Object.fromEntries(
            Object.entries(config.vars).map(([key, value]) => [
              key,
              { type: "text", value },
            ]),
          ),
          ASSETS: { type: "assets" },
          DB: { type: "d1", ...owner.database },
          MEDIA: {
            type: "r2",
            name: action === "wrong-build" ? "different-bucket" : owner.bucket,
          },
        },
      }),
    );
    writeFileSync(file, JSON.stringify(target));
    writeFileSync(log, "");
    const result = spawnSync(
      process.execPath,
      ["--import", preload, "scripts/deploy.mjs", ...args],
      {
        cwd,
        env: {
          ...env,
          ACTION: action,
          REMOTE_SHA: action === "remote" ? "b".repeat(40) : sha,
        },
        encoding: "utf8",
        timeout: 15000,
      },
    );
    return {
      ...result,
      calls: readFileSync(log, "utf8").trim().split("\n").filter(Boolean),
    };
  }
  const preflight = run("", ["--check-owner-target", file]);
  assert.equal(preflight.status, 0, preflight.stderr);
  assert.equal(JSON.parse(preflight.stdout).revision, sha);
  assert.deepEqual(preflight.calls, []);
  assert(!existsSync(join(cwd, ".release")));
  for (const result of [
    run("", []),
    run("", ["--owner-target", file], { ...owner, worker: "other" }),
    run("remote"),
    run("drift"),
    run("wrong-build"),
  ]) {
    assert.notEqual(result.status, 0);
    assert(!result.calls.some((c) => c.includes("cf ")));
  }
  const failed = run("fail");
  assert.notEqual(failed.status, 0);
  assert(failed.calls.at(-1).includes("migrations apply"));
  const redirected = run("redirect");
  assert.notEqual(redirected.status, 0);
  assert(redirected.calls.every((c) => !c.includes("wrong.test")));
  const ok = run("");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Verified live guestbook/);
  assert.deepEqual(
    ok.calls.filter((c) => c !== "remote"),
    [
      owner.accountId + " check",
      owner.accountId + " build:worker",
      owner.accountId +
        " cf d1 migrations apply " +
        owner.database.id +
        " --dir migrations --mode production",
      owner.accountId + " cf deploy --no-provision --mode production",
      owner.publicOrigin + "/build.json error",
      owner.publicOrigin + "/ manual",
      owner.publicOrigin + "/image.jpg manual",
    ],
  );
  assert(!existsSync(join(cwd, ".release/timing")));
});
