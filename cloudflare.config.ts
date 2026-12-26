import { bindings, defineConfig, triggers } from "cf/config";
import { readFileSync } from "node:fs";

// Composer and the read-only moderation helper use the same reviewed inventory.
const root = JSON.parse(
  readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"),
);

export default defineConfig(({ mode }) => {
  if (mode !== "production" && mode !== "preview")
    throw Error("Choose --mode preview or --mode production.");
  const preview = mode === "preview";
  const target = preview ? root.env.preview : root;
  const [db] = target.d1_databases;
  const [bucket] = target.r2_buckets;
  if (
    preview &&
    (db ||
      bucket ||
      target.routes.length ||
      target.services.length ||
      target.triggers.crons.length ||
      target.workers_dev ||
      target.preview_urls ||
      Object.values(target.vars).some(Boolean))
  )
    throw Error("Preview must stay isolated.");
  if (
    !preview &&
    (!db?.database_id ||
      !bucket?.bucket_name ||
      db.binding !== "DB" ||
      bucket.binding !== "MEDIA" ||
      target.d1_databases.length !== 1 ||
      target.r2_buckets.length !== 1 ||
      target.routes.length !== 1 ||
      !target.routes[0].custom_domain)
  )
    throw Error("Review the Guestbook storage and custom domain.");
  return {
    accountId: root.account_id,
    worker: {
      name: preview ? root.name + "-preview" : root.name,
      compatibilityDate: root.compatibility_date,
      compatibilityFlags: root.compatibility_flags,
      entrypoint: root.main,
      workersDev: target.workers_dev,
      previewUrls: target.preview_urls,
      observability: {
        enabled: root.observability.enabled,
        headSamplingRate: root.observability.head_sampling_rate,
      },
      assets: { runWorkerFirst: root.assets.run_worker_first },
      ...(preview
        ? {}
        : {
            domains: [target.routes[0].pattern],
            triggers: target.triggers.crons.map((schedule: string) =>
              triggers.scheduled({ schedule }),
            ),
          }),
      env: {
        ASSETS: bindings.assets(),
        PUBLIC_ORIGIN: bindings.text(target.vars.PUBLIC_ORIGIN),
        OWNER_STUDIO_URL: bindings.text(target.vars.OWNER_STUDIO_URL),
        RESOURCE_ACCOUNT_ID: bindings.text(target.vars.RESOURCE_ACCOUNT_ID),
        RESOURCE_ENVIRONMENT: bindings.text(target.vars.RESOURCE_ENVIRONMENT),
        MEMBER_ISSUER: bindings.text(target.vars.MEMBER_ISSUER),
        ...(preview
          ? {}
          : {
              ...(target.vars.OPEN_MESSAGE_INVITATION
                ? {
                    OPEN_MESSAGE_INVITATION: bindings.text(
                      target.vars.OPEN_MESSAGE_INVITATION,
                    ),
                  }
                : {}),
              DB: bindings.d1({ name: db.database_name, id: db.database_id }),
              MEDIA: bindings.r2({ name: bucket.bucket_name }),
            }),
      },
    },
  };
});
