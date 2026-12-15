# Develop Here / there

Use Node 26.13.1, pnpm 12.21.0 and the committed lockfile (`pnpm install --frozen-lockfile`). TypeScript 6.0.3, cf 1.1.0, Wrangler 4.164.0 and Prettier 3.10.1 are pinned. No Bun or GitHub Actions are required.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Emit the browser assets, apply migrations to local D1 and start the local Worker with its Git revision and manifest. |
| `pnpm source:write` | Strictly check Worker and browser source; regenerate committed JavaScript and publisher declaration. |
| `pnpm check:types` | Check separate Worker and DOM environments and reject stale generated output. |
| `pnpm lint` | TypeScript unused-local/parameter checks; this scoped semantic lint is not an ESLint claim. |
| `pnpm format:check` / `pnpm format` | Check or format the explicit maintained-source/gate list in `scripts/format-source.mjs`. |
| `pnpm test` | Behavior, moderation/privacy, source revocation and sharing regressions with fictional fixtures. |
| `pnpm build` | Check types and asset parity, then build the production Worker locally with cf. |
| `pnpm check` | One TypeScript pass per project checks types, generated output and unused symbols. Formatting and tests follow. |
| `pnpm run deploy` | Exact clean pushed main, full check/build, source recheck, forward DB migrations, source recheck, upload and live source/sharing verification. |

`src/browser/guest-postcard.ts`, `navigation.ts` and `owner.ts` own the postcard preview/submission, reader theme/collection filtering and local owner login/settings/photo/moderation journeys. Their outputs live under `public/brand`. `src/publisher.mts` produces `src/publisher.mjs` and its declaration together. `scripts/source-map.json` explicitly maps every emitted output; checks compile in memory and never rewrite source. Edit the typed source, run `pnpm source:write`, and commit reviewed source and output together.

The Worker program uses Workers globals and the browser program uses DOM globals, without combining their incompatible environments. Existing Worker SQL row/configuration `any` shapes remain a documented legacy boundary; this slice does not claim to validate every database result at runtime. New maintained browser/publisher modules use strict checking. The small pre-paint theme bootstrap and public console discovery message remain nonce-bearing server-rendered literals. Shared launcher/sharing/performance code and the licensed web-vitals bundle retain their explicit upstream maintenance/provenance boundary. Each app commits and releases its own assets; no Composer runtime dependency or automatic update is added.

The deployment script runs a production-mode dry run with automatic provisioning disabled. It captures the reviewed SHA/config/source before checking and building, then rechecks main/HEAD/origin-main, clean status, config and all tracked file bytes/types before forward DB migrations and again immediately before upload, including assume-unchanged/skip-worktree edits. Failed migrations abort before upload. It sets the reviewed account and source SHA. Upload uses `cf deploy --mode production --no-provision` so missing resources cannot be created implicitly. Local browser and build evidence does not establish production, physical-device or platform-unfurl acceptance.

Here / there owns D1 photo/moderation records, private R2 media, guest postcards and the provider API. Linkarooie consumes only currently approved public items; it does not acquire ownership of this data or permission to approve an item. Do not change resource identifiers or import real private data for a test. Source extraction preserves routes, request schemas and CSP; resource provisioning and Composer source pins are separate release work.

`src/photo-view.ts` is the browser-safe, app-owned current-eligibility and public
item view adapter. The Worker provider API uses it directly. A reviewed consumer
may copy this MIT source at an exact application revision; it supplies its own
isolated transport locations and never acquires production records or media.

## Standalone release timing

Run `pnpm run deploy` from a clean, reviewed checkout. To include editing time, set
`GUESTBOOK_FIRST_EDIT_AT` to the UTC timestamp of the first edit. Qualification
already checks generated source and types. The deploy then runs the Worker dry
run, checks the source again before migration and upload, and verifies the live
revision and sharing metadata. Keep using `pnpm build` for a separate local build.

The routine target is three minutes. At five minutes the release reports a
breach to this repository and continues the safety checks. Use a repository
token with Issues write access as `GH_TOKEN` for reporting. Keep receipts in
`.release/timing/` private. Run `pnpm release:watchdog --check-stuck` after an
interruption and `pnpm release:watchdog --retry-pending` after a GitHub outage.

## Check the Worker locally

`cloudflare.config.ts` reads the same reviewed `wrangler.jsonc` inventory as Composer and the owner review helper. `wrangler.config.ts` supplies the public asset directory and embeds the current Git SHA and manifest. Keep Wrangler for bundling, the named service test and the read-only moderation query. That query uses an explicit config and the existing JSON output format. It accesses private production data and is outside local acceptance.

- `pnpm dev` selects the production binding names for local simulations. The D1 migration command passes `--local` and the development server uses local D1 and R2. Check the binding summary before using fictional data.
- `pnpm exec cf deploy --mode preview --no-provision --dry-run` checks that preview ships with empty resource identity and no storage, domain or schedule. The preview Worker can answer `/build.json`. It cannot serve a collection without a database.
- `pnpm exec cf deploy --mode production --no-provision --dry-run` checks the production bundle without uploading. Verify the account ID in `.cloudflare/output/v1/config.json` and the Worker, bindings, assets, route and schedule in `.cloudflare/output/v1/workers/default/worker.config.json`.
- `pnpm test:member-runtime` builds the production bundle and exercises the named service in an isolated fictional database and bucket.

Keep production migrations inside the guarded release. cf uses the D1 database ID and defaults to remote access. A code rollback must preserve the existing database, migration history, private media, secrets and service bindings.
