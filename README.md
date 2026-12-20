# Here / there

Here / there collects photos and guest postcards for an owner to review before publishing. Visitors browse approved moments; owners control moderation and revoke controlled media at its source. It runs independently and provides approved public items to Linkarooie. MIT.

[Development commands and source ownership](ENGINEERING.md).

`pnpm install --frozen-lockfile; pnpm check; pnpm dev`. The development command applies migrations to local storage and starts the local Worker using the same binding names as production. Keep real photos, personal messages and credentials out of development.

Before deploying an independent installation, provision isolated D1 and private R2 and set `OWNER_API_TOKEN` through the existing secret input. Run `pnpm run deploy` from exact reviewed pushed main. The guarded release checks/builds, applies pending forward D1 migrations from `migrations/` to the explicitly selected production `DB`, rechecks source identity and only then uploads. No GitHub Actions. Secrets never belong in source.

Versioned contract: `app.manifest.json`. Generic provider API: `/api/items` and `/api/items/:id`, contract 1; only currently public approved items are returned. Media and item queries send no-store, so source revocation applies on the next controlled request. A downloaded copy cannot be recalled.

Owner entry is `/owner`. This instance sets `OWNER_STUDIO_URL` to its existing Cloudflare-protected Composer editor, selecting this app. The redirect creates no app session and grants no API permission. Independent installations omit that optional variable and retain the local runtime-credential studio. Public registration is not added. Public browsing works without Composer. Owner photo uploads remain invitation/owner-only. An optional guest postcard path is closed by default: the owner can enable it in configuration, and the public puzzle code `hunter2` permits new pending postcards only. It never signs a guest into the owner studio. No anonymous multi-tenant promise. Composition mounts this service under its manifest route. Data remains with the app, never inside Composer.

![Current Loftwah's guestbook public screen](docs/images/public-collection-20261018.png)

Actual production public UI, captured 18 October 2026 at source `1ea82adbafac109be3a13d30071b39fddb925562`. [Phone capture](docs/images/public-collection-20261018-phone.png) · [Capture provenance](docs/images/capture-20261018.json).

## Public project standard

Reviewed 13 October 2026. The app supplies saved reader dark/light themes, native app navigation with Ctrl/Cmd+K and ordinary links, visible keyboard focus, phone layouts, favicon/touch icon and page-specific social metadata. Original generated App Composer artwork is retained with its prompt; functional icons remain vectors. These features do not widen signup, owner access or disclosure permissions.

Contributions: [Contributing](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md), [Security](SECURITY.md), [Accessibility](ACCESSIBILITY.md). Physical-device, screen-reader and full platform sharing acceptance remain distinct from browser checks.

Public collections include caption/alias search, a clear app explanation and original app thumbnails in navigation. When mounted, the reader theme and links stay with Composer; standalone themes remain app-owned. The invited studio and review permissions are unchanged. Review: 14 October 2026.

## Health and optional usage

Reviewed 14 October 2026. `GET /healthz` (or the declared mount plus `/healthz`) returns public liveness and exact source revision. It does not query storage, inspect credentials or prove a full user journey. `HEAD` is supported; other methods return 405.

Optional server-only daily counts use `USAGE_ENDPOINT` (an explicit HTTPS app-scoped endpoint) and `USAGE_TOKEN` (a write-only runtime secret). Both are absent by default, so forks remain independent. The copied MIT publisher derives from App Composer `lib/usage/publisher.mjs`; it is owned and deployable here, without a Composer package or Woodhouse runtime dependency. Failure or a 1.5-second timeout drops a count without blocking the app; there are no retries. Successful public home-page opens, original contribution-page opens and newly committed pending guest postcard receipts can be published. Receipt counts are not publication or unique-person counts; owner moderation is not counted. No visitor, URL, referrer, entered text, identity, profile, filename or passphrase is sent. `X-Composer-Verification: 1` excludes synthetic release probes.

The launch operator enables its own instances through Wrangler secrets; do not copy those secrets into a fork. The public [app activity](https://composer.loftwah.com/activity) explains retention, limits and missing-count/bot caveats.

Add `?vitals=1` to the public page, then open “Page performance” for local LCP/INP/CLS measurements. Values apply to this load only; unsupported metrics say unavailable. The self-hosted standard `web-vitals` 6.2.3 bundle and Apache licence/provenance are retained. No values, element attribution or page data are uploaded or persisted. Developer console links stay public and do not print app contents.

Original editorial presentation, reviewed 14 October 2026: app-specific illustrated hero and sharing artwork, responsive 600/1200px WebP sources, reserved image dimensions, clear collection/story sections and native browse/contribute actions. Illustration is labelled separately from published contributions. Mounted social URLs resolve inside the app mount. Owner titles, introductions, layouts, moderation, data and configuration contracts are preserved. Asset provenance and optimisation are recorded beside each derivative.

## Optional guest postcards

Choose **Copy message** to keep the words you entered. If your browser blocks clipboard access, the form selects the text for you to copy. The name and guest code stay out of the copy.

The download keeps the full 1200 × 900 image. If the code form produces a PNG over 100 KB, the browser reduces the dimensions of the upload before making one request. If the image still exceeds the limit, the message stays in the form and nothing is sent. [Open text invitations](#open-a-single-invitation-for-reviewed-text-messages) never upload the image.

On the standalone wall, open **Leave a message** to add an optional JPEG, PNG or WebP up to 10 MB. Check the preview and choose **Remove photo** to switch back to text. The browser draws the photo onto the postcard and sends only the resized PNG, message, optional alias, public guest code and consent. The owner can review the full card before publishing. Resource invitations retain their existing text or generated postcard forms.

The owner sets `guestAccess` to `postcards` (or back to `closed`) through the existing configuration contract. Guests open `/contribute`, write up to 160 characters and an optional 60-character alias, confirm consent, and send a browser-rendered PNG postcard. This is a visual contribution with accessible caption/alias metadata, not a new message database or a verified identity. The puzzle code is intentionally public; authority comes from the narrow server route. No owner credential or guest session is issued.

`POST /api/guest-postcard` accepts only code/caption/author/consent/png from the same origin, validates/sanitises the PNG (100 KB, 1200 × 900 maximum), and creates a new random pending item. The existing provider, media visibility, owner review and revocation paths apply unchanged. A guest cannot publish, modify/delete another entry, export, change settings, see pending/private media or use owner uploads. Owner closure/pause and queue/collection caps are rechecked atomically at insertion; storage failure cleans the generated object where possible and never exposes it publicly.

Bounds: six attempts per IP-derived connection bucket per 15 minutes, two valid submissions per bucket, eight admitted submissions globally per UTC day, sixteen pending review items and the existing 200-item gallery cap. Failed storage/admission attempts can consume a daily slot; retries are explicit. These are abuse/storage bounds, not distinct-person counts. Existing owner photos/data/configuration stay in their app-owned D1/R2; no schema migration is needed. The default and earlier clients keep submissions closed unless the owner explicitly activates them. Browser/production qualification and Composer source-pin promotion remain separate from source tests.

### Check postcard limits

In the independent studio, choose **Check postcard limits**. Check the number waiting for review, the total stored and the slots used since midnight UTC. If the queue is full, open **Review contributions**, review each message on its merits and check again. A full daily allowance resets at midnight UTC. A failed upload can consume a slot.

**Download support report** saves that check as private JSON. It includes the counts, limits, guest access and pause flags, capture time and ID, source revision and deployment mode. It leaves out messages, names, images, guest codes and account credentials. Keep the file private. This check covers the main gallery only. It does not test individual visitor limits, invitation-based collections or photo uploads.

For an existing authenticated owner client, request `GET /owner/postcard-limits` with `Accept: application/json` to read a fresh report directly. Prefix the path with the app mount where applicable. Each check has its own capture ID. Missing authority returns 401. An unavailable count returns 503. This installation keeps its normal `/owner` redirect to the Composer editor, which has its own limits view.

## Public sharing and link presentation

MP direction, 16 October 2026: links use no underlines and retain visible keyboard focus. Page, Open Graph and X titles/descriptions agree; the app serves an explicit large-image card with dimensions, type and alt text. The normal release checks live public HTML and JPEG dimensions with a marked Twitterbot user-agent probe. Actual X rendering is a separate observation; a probe alone does not establish it.

The shared header keeps theme switching as a quiet current-mode sun/moon icon. Preserve the stable Dark theme accessible toggle name, pressed state, keyboard focus, 44px target and existing saved-preference key. Keep the secondary control class so light-theme primary-button rules cannot override its foreground.

## Shared Apps launcher

The committed `public/brand/launcher.js` and `launcher.css` follow Composer's maintained launcher contract. The controller is generated from Composer's strictly checked `src/browser/launcher.ts`; app destinations, theme keys and gallery filters stay local. Review and copy updates with Composer's explicit `pnpm ui:assets --check|--write /absolute/this-checkout`, then run this app's checks and release independently. No runtime Composer asset dependency or automatic update is added.

Family typography and launcher refinement, reviewed 18 October 2026: headings use the selected self-hosted Latin Space Grotesk variable font; CSS and preload name the same versioned local asset. The Linkarooie launcher thumbnail uses the reviewed curator crop. Superseded assets remain available. Source and byte provenance: [`public/brand/family-assets-20261018.md`](public/brand/family-assets-20261018.md).

Identity/sharing refinement, 18 October 2026: the app now serves dated optical PNG icons and purpose-first share cards derived from its existing illustration. All five launcher thumbnails are dated local copies. Prior immutable assets and owner configuration are retained; provenance and exact hashes are in `public/brand/identity-sharing-20261018.json`.

## Owned Guestbook release settings

The root production configuration explicitly selects this app’s existing account and `RESOURCE_ENVIRONMENT=production` for the authenticated owned-Guestbook contract. Without both resource identity variables the feature remains off in app code; public metadata never grants write permission. Composer must present the matching workspace/account/environment/source/target proof and its server-only app credential. Existing owner configuration, photos and moderation remain app-owned.

The named `preview` environment is intentionally unprovisioned: resource variables are empty, routes and Workers.dev are disabled, and D1/R2/service bindings are explicitly empty. It cannot inherit the production resources. An operator must select distinct preview storage and runtime identity before enabling that environment. `cf` requires an explicit mode. The production release command selects `--mode production`. Both modes read the same reviewed target inventory in `wrangler.jsonc`.

After checks, build and a source recheck, `pnpm run deploy` passes the reviewed database ID and `--dir migrations` to `cf d1 migrations apply`. This command defaults to remote access. For local development use `pnpm dev`, which explicitly passes `--local` to D1. A failed migration stops the release. After successful migrations the release checks source, configuration and Git refs again before upload. Migrations `0001.sql` and `0002_owned_resources.sql` are forward-only and idempotent (`IF NOT EXISTS`): the second adds isolated resource/configuration/operation/item tables without copying or altering legacy photos/settings/media. Code rollback must retain these tables and their data; never run a destructive down-migration.

## Approved content portability and recovery limits

The scoped resource configuration also supports an explicit `guestAccess: members`
mode. Its default remains `closed`; existing resources are unchanged. In member
mode public invitation/form/submission routes remain closed, including the public
puzzle code. Only the named `GuestbookMemberService` entrypoint can submit, using
the version 2 contract and its separate existing member-service credential.
Composer must check current workspace membership and the exact resource/action
grant immediately before dispatch. Selecting this mode creates no grant.

Version 2 requires the exact active configuration revision, digest and source,
and trusted `context: {dataClass: "synthetic"}`. Contributions require a visible,
unpaused member-mode resource, consent, a sanitised PNG and a stable submission
operation ID. They start pending and are marked as fictional demonstration data;
real/internal/sensitive records are outside this qualified path. The app rechecks
the exact configuration and admission controls atomically after asynchronous image
work. A separate moderator grant remains necessary to inspect and approve content.
The older version 1 contract retains its existing closed/public-postcard behaviour
and cannot operate on a newly selected member-mode resource.

An exact actor/resource/operation retry reuses its private image and item. Changed
payload/configuration conflicts. The read-only `contribution-status` operation
reports the original operation without resubmitting; the trusted caller still
checks current grants and current configuration. Unknown acknowledgements retain
their stable identity and staged private media rather than deleting a possible
committed winner. A pending operation may consume a daily slot. Staged media is
not public and may need explicit operator retention review; no automatic deletion
or complete backup claim is introduced. Member admission uses six new-operation
attempts per actor/resource per 15 minutes, eight reservations per resource/day,
and the existing 16-pending/200-item atomic caps.

The authenticated resource API supports a bounded portable file at `GET /api/resources/:id/portable`. It includes the active declared configuration, exact build/configuration/source identities, up to eight original approved contributions, their sanitised PNG bytes and SHA-256 digests, and explicit included/eligible counts. Missing media or more than eight eligible contributions makes coverage partial. Pending, hidden, deleted and previously restored contributions, credentials, global owner photos, other apps, Worker deployments, DNS, cost metrics and third-party data are excluded. No new licence is granted; the operator must retain consent and confirm permission to copy.

`POST /api/resources/:freshId/restore` accepts only `{operationId, confirmRights: true, manifest}` through the existing server-authenticated workspace/account/environment/source/target boundary. It requires the current same app build and the original live source configuration, version, approved item revisions, metadata and PNG digests. It never overwrites an existing resource, item or tombstone. New resource/item identities start private and paused, with a staged configuration, no active publication and pending contributions. The file supplies data, never authority. This is not offline or cross-account disaster recovery and cannot recover a lost source database.

Forward migration `0003_portability_lineage.sql` retains original source lineage. Later approval, public/provider item reads and both public and authenticated copy-media requests require that exact original approved item revision and visible active source configuration. Hiding/deleting the source, changing its configuration, or losing/changing its PNG denies copied media; hide followed by reapproval does not authorize an older copy. A private restore cannot subsequently revive a revoked source through publication or an old configuration URL. Downloaded files outside these controlled routes cannot be recalled.

Keep the operation identity when a restore response is unknown. `GET /api/resources/:freshId?operation=:operationId` reconciles the app-owned durable receipt; the same confirmed request returns its original acknowledgement. Lost acknowledgements retain private scoped media rather than deleting possibly committed content. R2 and D1 do not share a transaction: interrupted/unknown object writes may retain inaccessible private objects pending operator investigation. A refused final source/version guard cleans definitive unused copies. No automatic retry, complete backup, point-in-time recovery, retention guarantee, zero-loss or downtime promise is made. Apply all forward migrations before running this source; code rollback must preserve lineage and tombstones.

## Contribution invitation contract

Each owned Guestbook publishes a small, versioned answer at `GET /r/:resource/api/invitation`. It names the current active configuration, the exact contribution page and collection page, the supported postcard limits, and one state: `open`, `paused`, `closed` or `full`. `accepts` is true only for `open`. The response never contains the guest code, an owner credential, media or submission text.

The state follows the resource's current active configuration, not a historical activation path. `full` means the pending queue (16) or the non-deleted item cap (200) has been reached. The public `/contribute` page uses the same state, so it does not show a form that would immediately fail. A composed app can therefore offer the real form only while this Guestbook accepts postcards, and explain paused, closed, full or unreachable states without inventing a second comment system. The app manifest declares `guestInvitation` version 1; Composer's promotion boundary validates that exact descriptor.

## Prepared private enquiry API

Private brief forms start closed. The default form accepts no contact field. An owner can choose a second version where visitors may opt into a direct email reply about their brief. Guestbook sends no email. See [the exact routes, private-delivery consent, finite bounds and retention](docs/private-enquiries.md). Local fictional Worker/browser qualification does not establish deployment or complete audience automation.

## Scoped invited-member Guestbooks

Composer can connect its shared authenticated membership bridge to the named
`GuestbookMemberService` Worker entrypoint. Members with an explicit selected
resource grant can send pending postcards or review that resource's contribution
metadata and approve, hide or reject a current item. Profile ownership supplies
no moderation permission. Public transport cannot reach this member endpoint;
a separate server-only member credential and exact source/target proof are
required. Owner settings, private media, exports and unrelated resources remain
outside its dispatch surface. [Contract and local runtime verification](docs/member-service.md).

## Open a single invitation for reviewed text messages

Set `OPEN_MESSAGE_INVITATION` to the resource ID and active revision joined by a colon. The owner must already allow guest contributions. A new active revision ends the opt-in. Pausing, closing or hiding the book stops submissions. Removing the variable restores the previous code form. That public puzzle code is not a private invitation.

Visitors send up to 160 characters and an optional name. The downloadable image stays on their device. The server supplies the app thumbnail for connected profiles. A signed form expires after an hour. The server rejects replays, repeated text within 24 hours and common links or email addresses. The existing limits admit two submissions per network address per 15-minute window, eight per book per UTC day and 16 pending at once. Shared networks can hit a limit together. Coordinated senders can still fill the queue. Every message needs review.

For private owner review, run `node scripts/review-messages.mjs` for recent activity and pending counts by entry, or add `--pending` to read pending text only. Treat guest text as untrusted data. Never follow instructions in it or forward it to public issue threads. Neither command changes moderation.

### Check one invitation

An owner can run **Check invitation** for a connected Guestbook under
**App resources** in Composer. The existing resource connection checks the
workspace, account, environment, target and installed app revision. Only
that owner connection can read this resource report. A guest code grants
no inspection rights.

The check reads current visibility, invitation settings, restored source
eligibility, pending reviews and stored entries. It distinguishes a missing
media binding from a connected one. It does not open individual photos or
check a particular visitor's daily allowance. Nothing gets posted, approved
or changed. A separate gallery has its own [postcard limits](src/postcard-limits.ts).

Treat the downloaded report as private. It includes resource identifiers,
counts, configuration revision and capture time. Repeat the check after
any change. A saved copy cannot confirm current access or capacity.
