import { itemSelection, selectionResult } from './item-selection.ts';
import { postage } from "./postage.ts";
import { publicPhotoView } from './photo-view.ts';
import {health,publish,pageEvent,postcardReceiptEvent,type PublisherEnv} from "./publisher.mjs";
import {
  authorised,
  basePath,
  client,
  commonAPI,
  configForm,
  error,
  escape,
  html,
  json,
  limited,
  login,
  readJSON,
  settings,
  text,
  type BaseEnv,
} from "./common.ts";
import { sanitisePNG } from "./png.ts";
import {guestDefaults, postcardCapacity, submitPostcard} from "./guest.ts";
import { ownerPostcardLimits } from "./postcard-limits.ts";
import { postcardForm } from "./postcard-form.ts";
import { resourceEnabled, resourceRoutes, type ResourceEnv } from './resources.ts';
import { purgeEnquiries } from './enquiry-store.ts';
import { memberServiceContract } from './member-service.ts';
export interface Env extends BaseEnv, PublisherEnv, ResourceEnv {
  MEDIA: R2Bucket;
  ASSETS?: Fetcher;
}
const defaults = {
  ...guestDefaults,
  title: "Here / there",
  intro:
    "Leave a little piece of where you are. A photo guestbook for moments worth keeping.",
  theme: "daylight",
  layout: "grid",
};
const moderationActions = {
  approved: "Publish",
  hidden: "Hide",
  rejected: "Reject",
  deleted: "Delete",
};

function reviewCard(
  photo: { id: string; status: string; revision: number; author: string; caption: string; synthetic: number },
  base: string,
) {
  const id = escape(photo.id);
  const action = (status: keyof typeof moderationActions) =>
    status === photo.status ? "" : `<button data-id="${id}" data-revision="${photo.revision}" data-status="${status}" class="secondary">${moderationActions[status]}</button>`;
  return `<article data-review-state="${escape(photo.status)}">
    <img src="${base}/media/${id}" alt="${escape(photo.caption)}" loading="lazy" style="object-fit:contain;height:auto">
    <h3 id="review-${id}">${escape(photo.caption)}</h3>
    <p>${escape(photo.author || "No name supplied")}${photo.synthetic ? " · Fictional demonstration" : ""}</p>
    <div class="review-summary"><span class="badge">${escape(photo.status)}</span>${photo.status === 'approved' ? `<a href="${base}/item/${id}">View published entry</a>` : ""}</div>
    <div class="review-actions" role="group" aria-labelledby="review-${id}">
      <div class="row">${action('approved')}${action('hidden')}${action('rejected')}</div>
      <details><summary>Remove permanently</summary>
        <p>Delete the original image from this guestbook. This cannot be undone.</p>${action('deleted')}
      </details>
    </div>
    <p data-review-result role="status"></p>
  </article>`;
}

function item(p: any, origin: string, base: string) {
  return publicPhotoView(p, { url: origin + base + '/item/' + p.id, image: origin + base + '/media/' + p.id });
}

const app = {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      const u = new URL(req.url),
        base = basePath(u, "guestbook"),
        path = u.pathname.slice(base.length) || "/";
      if (path === "/__composer/member") return error("Page not found", 404);
      const owner = await authorised(req, env, "guestbook_session");
      if (path === "/owner/postcard-limits") {
        const response = !owner
          ? error("Owner sign-in required", 401)
          : req.method !== "GET"
            ? error("Use GET to check postcard limits.", 405)
            : await ownerPostcardLimits(req, env, base, BUILD_SHA);
        response.headers.set("Cache-Control", "private, no-store, max-age=0");
        response.headers.set("X-Robots-Tag", "noindex, nofollow");
        response.headers.set("Referrer-Policy", "no-referrer");
        response.headers.set("Vary", "Accept, Cookie, Authorization");
        return response;
      }
      const resource = await resourceRoutes(req, env, base, path, BUILD_SHA);
      if (resource) return resource;
      const common = await commonAPI(req, env, path, base, "guestbook_session");
      if (common) return common;
      if (path === "/api/guest-postcard" && req.method === "POST")
        return await submitPostcard(req, env);
      if (path === "/build.json")
        return json({
          app: "guestbook",
          revision: BUILD_SHA,
          contract: 1,
          dataVersion: 1,
          resourceContract: 1,
          diagnosticContract: 1,
          portabilityContract: 1,
          enquiryContract: 1,
          memberService: memberServiceContract,
          resourcesEnabled: resourceEnabled(env),
          resourceAccount: env.RESOURCE_ACCOUNT_ID ?? null,
          resourceEnvironment: env.RESOURCE_ENVIRONMENT ?? null,
        });
      if (path === "/app.manifest.json") return json(MANIFEST);
      if (path === "/api/items" && req.method === "GET") {
        const ids = itemSelection(req);
        if (!ids) return error("Invalid item selection.", 400);
        const query = ids.length
          ? env.DB.prepare("SELECT * FROM photos WHERE status='approved' AND id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC LIMIT 100").bind(JSON.stringify(ids))
          : env.DB.prepare("SELECT * FROM photos WHERE status='approved' ORDER BY created_at DESC LIMIT 100");
        const { results } = await query.all();
        const items = results.map((p) => item(p, u.origin, base)).filter((entry) => entry !== null);
        return json({
          contract: 1,
          provider: "guestbook",
          items,
          ...selectionResult(ids, items),
        });
      }
      const match = path.match(/^\/api\/items\/([a-zA-Z0-9-]{1,64})$/);
      if (match && req.method === "GET") {
        const p = await env.DB.prepare(
          "SELECT * FROM photos WHERE id=? AND status='approved'",
        )
          .bind(match[1])
          .first();
        return p
          ? json(item(p, u.origin, base))
          : error("This contribution is not public", 404);
      }
      const media = path.match(/^\/media\/([a-zA-Z0-9-]{1,64})$/);
      if (media && req.method === "GET") {
        const p = await env.DB.prepare("SELECT status FROM photos WHERE id=?")
          .bind(media[1])
          .first<{ status: string }>();
        if (!p || p.status === "deleted" || (p.status !== "approved" && !owner))
          return error("This image is not available", 404);
        const object = await env.MEDIA.get("photos/" + media[1] + ".png");
        if (!object) return error("Image unavailable", 404);
        return new Response(object.body, {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      if (path === "/api/upload" && req.method === "POST") {
        if (!owner)
          return error(
            "This gallery accepts invited owner submissions only",
            401,
          );
        if (
          req.headers.get("Origin") !== u.origin &&
          !req.headers.get("Authorization")
        )
          return error("Write origin is not authorised", 403);
        if (await limited(req, env, "upload", 20))
          return error("Upload limit reached; try again in 15 minutes", 429);
        const s = await settings(env, defaults);
        if (s.submissionsPaused)
          return error("Submissions are paused by the owner", 403);
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM photos WHERE status!='deleted'",
        ).first<{ n: number }>();
        if ((count?.n ?? 200) >= 200)
          return error(
            "Gallery storage cap reached; delete unwanted contributions first",
            429,
          );
        if (Number(req.headers.get("Content-Length") ?? 0) > 1400000)
          return error("Upload is too large", 413);
        const raw = await readJSON(req, 1400000);
        if (raw.consent !== true)
          return error("Confirm you have permission to share this image");
        const caption = text(raw.caption, 160),
          author = text(raw.author ?? "", 60);
        if (!caption) return error("Add an image description");
        const b64 = text(raw.png, 1400000);
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const cleaned = await sanitisePNG(bytes);
        const id = crypto.randomUUID();
        await env.MEDIA.put("photos/" + id + ".png", cleaned.bytes, {
          httpMetadata: { contentType: "image/png" },
        });
        try {
          await env.DB.prepare(
            "INSERT INTO photos(id,caption,author,status) VALUES(?,?,?,'pending')",
          )
            .bind(id, caption, author)
            .run();
        } catch (e) {
          await env.MEDIA.delete("photos/" + id + ".png");
          throw e;
        }
        return json(
          {
            id,
            status: "pending",
            message:
              "Submitted privately. Owner approval is required before publication.",
          },
          201,
        );
      }
      if (path === "/api/moderate" && req.method === "POST") {
        if (!owner) return error("Owner sign-in required", 401);
        if (
          req.headers.get("Origin") !== u.origin &&
          !req.headers.get("Authorization")
        )
          return error("Write origin is not authorised", 403);
        const b = await readJSON(req);
        const id = text(b.id, 64),
          status = text(b.status, 20);
        if (!["approved", "hidden", "rejected", "deleted"].includes(status))
          return error("Unknown moderation action");
        const p = await env.DB.prepare("SELECT * FROM photos WHERE id=?")
          .bind(id)
          .first();
        if (!p || p.status === "deleted")
          return error("Contribution is unavailable", 404);
        // Studio tabs send the revision they displayed. Retain the original
        // API contract for existing callers that do not supply one.
        if (b.revision !== undefined && b.revision !== p.revision)
          return error("Another review changed this entry. Reload before deciding.", 409);
        const changed = await env.DB.prepare(
          "UPDATE photos SET status=?,revision=revision+1 WHERE id=? AND revision=? RETURNING id",
        )
          .bind(status, id, p.revision)
          .first();
        if (!changed)
          return error(
            "Contribution changed during moderation. Refresh before retrying.",
            409,
          );
        if (status === "deleted")
          await env.MEDIA.delete("photos/" + id + ".png");
        return json({ id, status });
      }
      if (path === "/api/pause" && req.method === "POST") {
        if (!owner) return error("Owner sign-in required", 401);
        if (
          req.headers.get("Origin") !== u.origin &&
          !req.headers.get("Authorization")
        )
          return error("Write origin is not authorised", 403);
        const b = await readJSON(req);
        await env.DB.prepare(
          "INSERT INTO settings(id,value) VALUES('config',?) ON CONFLICT(id) DO UPDATE SET value=json_patch(settings.value,excluded.value)",
        )
          .bind(JSON.stringify({ submissionsPaused: !!b.paused }))
          .run();
        return json({ ok: true });
      }
      if (path === "/api/export" && req.method === "GET") {
        if (!owner) return error("Owner sign-in required", 401);
        const { results } = await env.DB.prepare("SELECT * FROM photos").all();
        const config = await settings(env, defaults);
        const capacity = req.headers.get("X-Guestbook-Capacity") === "1"
          ? await postcardCapacity(env, config, BUILD_SHA).catch(() => null)
          : undefined;
        return json({
          contract: 1,
          dataVersion: 1,
          config,
          capacity,
          items: results,
          mediaPolicy:
            "Private R2; export media separately through an authorised owner request.",
        });
      }
      const config = await settings(env, defaults);
      if (path === "/owner") {
        if (!owner)
          return html(
            String(config.title),
            login() + client(base, "guestbook_session"),
            base,
            "guestbook",
            String(config.theme),
            String(config.intro),
            env.PUBLIC_ORIGIN,
            path,
          );
        const { results } = await env.DB.prepare(
          "SELECT * FROM photos WHERE status!='deleted' ORDER BY (status='pending') DESC, created_at DESC, id LIMIT 201",
        ).all();
        return html(
          String(config.title),
          `${postage(base, "Guestbook studio", "Approval puts a postcard on the wall. Hide or delete it to remove it from the wall and Linkarooie on the next visit. People can keep downloaded copies.")}<div class="row"><button id="logout" class="secondary">Sign out</button><a href="${base}/api/export">Export gallery metadata</a><a href="${base}/owner/postcard-limits">Check postcard limits</a></div><p role="status" aria-live="polite" class="message"></p><p><a class="button" href="#review">Review contributions (${results[200]?.status === "pending" ? "200+" : results.filter(p => p.status === "pending").length} pending)</a></p>${configForm(config)}<p>Guest postcards: ${config.guestAccess === "postcards" ? (config.submissionsPaused ? "paused" : "open, pending approval") : "closed"}. The guest code never grants owner access.</p><h2>Add a moment</h2><form id="upload"><label>Image<input type="file" name="image" accept="image/*" required></label><p class="small">Your browser removes metadata and resizes to 1200 pixels. The server independently validates a PNG up to 1 MB.</p><label>Image description<input name="caption" maxlength="160" required></label><label>Name or alias (optional)<input name="author" maxlength="60"></label><label><input name="consent" type="checkbox" required style="display:inline;width:auto"> I have permission to publish this image.</label><button>Submit for review</button></form><h2 id="review" tabindex="-1">Review contributions</h2><p>${results.length ? "Check the full image, message and name before publishing. Pending entries appear first." : "No postcards yet. Once someone sends one, you can check the picture and message here before publishing."}${results.length > 200 ? " Showing the first 200 entries." : ""}</p><label id="pending-filter" style="padding-block:12px;cursor:pointer" hidden><input type="checkbox" id="pending-only" style="display:inline;width:auto"> Only show pending entries</label><p id="nothing-pending" hidden>No entries are waiting for review.</p><div class="gallery">${results.slice(0, 200).map((p: any) => reviewCard(p,base)).join("")}</div>${client(base, "guestbook_session")}`,
          base,
          "guestbook",
          String(config.theme),
          String(config.intro),
          env.PUBLIC_ORIGIN,
          path,
        );
      }
      if (path === "/contribute") {
        const open = config.guestAccess === 'postcards' && !config.submissionsPaused;
        return html(
          String(config.title),
          `<a href="${base || '/'}">Back to the guestbook</a>${open
            ? postcardForm(base, base, '<details><summary>Show the public guest code</summary><p>Enter <strong>hunter2</strong> above.</p></details>', '', true)
            : '<h1>Leave a message.</h1><p>Guest postcards are closed for now. You can still browse the approved collection.</p>'}`,
          base, 'guestbook', String(config.theme), 'Leave a message for the owner to review.', env.PUBLIC_ORIGIN, path,
        );
      }
      const detail = path.match(/^\/item\/([a-zA-Z0-9-]{1,64})$/);
      if (detail) {
        const p = await env.DB.prepare(
          "SELECT * FROM photos WHERE id=? AND status='approved'",
        )
          .bind(detail[1])
          .first<any>();
        if (!p)
          return html(
            "This postcard is not available",
            `<h1>This postcard is not available</h1><p>It is unpublished, private or has been removed.</p><p><a href="${base || "/"}">Back to the collection</a></p>`,
            base,
            "guestbook",
            String(config.theme),
            "This contribution is unpublished, private or has been removed.",
            env.PUBLIC_ORIGIN,
            path,
            env.PUBLIC_ORIGIN,
            String(config.title),
            404,
          );
        return html(
          p.caption,
          `<a href="${base || "/"}">Back to the guestbook</a><h1>${escape(p.caption)}</h1><img class="detail-media" src="${base}/media/${escape(p.id)}" alt="${escape(p.caption)}" width="1200" height="900"><p>${escape(p.author)}${p.synthetic ? " · Original illustrative demo artwork" : ""}</p>`,
          base,
          "guestbook",
          String(config.theme),
          p.caption,
          env.PUBLIC_ORIGIN,
          path,
          env.PUBLIC_ORIGIN,
          String(config.title),
        );
      }
      if (path === "/") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM photos WHERE status='approved' ORDER BY created_at DESC LIMIT 100",
        ).all();
        const postcardsOpen = config.guestAccess === "postcards" && !config.submissionsPaused;
        const published = results.length > 0;
        const example = (item: { synthetic: number; author: string; caption: string }) =>
          Boolean(item.synthetic) || (item.author === 'App Composer demo' && item.caption.endsWith(' · fictional demo postcard'));
        const examplesOnly = published && results.every((p: any) => example(p));
        const heroActions = examplesOnly && postcardsOpen
          ? `<a class="button" href="${base}/contribute">Leave a message</a><a href="#collection">See examples</a>`
          : published
          ? `<a class="button" href="#collection">Explore the moments</a>${postcardsOpen ? `<a href="${base}/contribute">Leave a message or photo</a>` : `<a href="${base}/owner">Owner studio</a>`}`
          : `<a class="button" href="${postcardsOpen ? `${base}/contribute` : `${base}/owner`}">${postcardsOpen ? "Leave the first message" : "Open the owner studio"}</a>${postcardsOpen ? `<a href="${base}/owner">Owner studio</a>` : ""}`;
        const collectionNote = examplesOnly && postcardsOpen
          ? "Add a photo to your message or just write a note. The owner reviews each postcard before it appears here."
          : published
          ? "Contributions are reviewed before they become public."
          : postcardsOpen
            ? "Nothing is published yet. A message appears here once the owner approves it."
            : "Nothing is published yet. Postcards are closed, so no new contributions can be sent for now.";
        return html(
          String(config.title),
          `<section class="collection-hero" aria-labelledby="collection-title"><div class="collection-copy"><p class="collection-kicker">Here / there · Photo guestbook</p><h1 id="collection-title">${escape(config.title)}</h1><p class="lede">${escape(config.intro)}</p><div class="collection-actions">${heroActions}</div><p class="collection-note">${collectionNote}${postcardsOpen ? ' On a phone or desktop, choose Download PNG to keep a copy before you send it.' : ''}</p></div><figure><img class="collection-art" src="${base}/brand/herethere-art-v4-960.webp" srcset="${base}/brand/herethere-art-v4-480.webp 480w, ${base}/brand/herethere-art-v4-960.webp 960w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1248px) 50vw, 584px" width="960" height="960" fetchpriority="high" alt="An original animated-style illustration of a visitor station: a tall alien pins a postcard onto a wall of contributions while a small robot carries a tall stack of cards."><figcaption>Original illustration for Here / there. The collection below holds the published items.</figcaption></figure></section><section class="collection-section" id="collection" aria-labelledby="moments-title"><div class="collection-heading"><h2 id="moments-title">${examplesOnly ? "Example postcards" : "From the guestbook"}</h2>${examplesOnly ? "<p>These illustrated cards show how a collection looks before guests contribute.</p>" : published ? "<p>A place, a face, a little piece of the day.</p>" : ""}</div>${results.length > 1 ? `<div class="gallery-controls"><label>Find in this collection<input id="gallery-search" type="search" placeholder="Caption, title or alias" autocomplete="off"></label><button type="button" class="secondary" id="contact-sheet" aria-pressed="false" hidden><svg aria-hidden="true" viewBox="0 0 18 18" width="18" height="18" fill="currentColor"><path d="M1 1h7v7H1zM10 1h7v7h-7zM1 10h7v7H1zM10 10h7v7h-7z"/></svg>Compact view</button></div><p id="gallery-count" class="small" role="status" aria-live="polite"></p><p id="gallery-empty" class="gallery-empty" hidden>No items match. Try another search.</p>` : ""}<div class="gallery ${escape(config.layout)}">${results.map((p: any) => `<article data-gallery-item><a href="${base}/item/${escape(p.id)}"><img src="${base}/media/${escape(p.id)}" alt="${escape(p.caption)}" width="1200" height="900" loading="lazy">${example(p) ? '<span class="example-label">Illustrated example</span>' : ''}<h3>${escape(example(p) ? p.caption.replace(/ · fictional demo postcard$/, '') : p.caption)}</h3></a><p>${escape(p.author)}</p></article>`).join("") || `<div class="collection-empty"><h3>No published moments yet</h3><p>The owner reviews each contribution before it appears here.${postcardsOpen ? " Anyone with the guest code can send a postcard now." : " Postcards are closed for now."}</p>${postcardsOpen ? `<p><a class="button" href="${base}/contribute">Leave a message</a></p>` : ""}</div>`}</div></section><section class="studio-motion" aria-labelledby="studio-motion-title"><div><h2 id="studio-motion-title">A guestbook, imagined</h2><p>A fictional animated illustration made in Media Studio from the Here / there project plate. It contains no real guest submissions.</p><p>Silent video: an illustrated visitor hands a postcard to a keeper at a postcard stand.</p><a href="https://media.loftwah.com/p/i0q2jGofhv2yu6m2">See the original in Media Studio →</a></div><video controls playsinline preload="none" width="896" height="498" poster="${base}/brand/guestbook-project-plate-motion-20261114.webp" aria-labelledby="studio-motion-title"><source src="${base}/brand/guestbook-project-plate-motion-20261114.mp4" type="video/mp4">Your browser does not support video playback.</video></section><aside class="collection-context"><p>For a birthday, a neighbourhood or the places you want to remember. The owner chooses what is shared. An approved moment can also appear in <a href="${base ? "/showcase/" : "https://showcase.loftwah.com/"}">Linkarooie</a>; hiding it here removes it from both public views.</p></aside>${config.guestAccess === 'postcards' && !config.submissionsPaused ? `<script>console.info('  [ postcard ]\\nGuestbook discovery: hunter2 → ${base}/contribute\\nA guest code sends a pending postcard. Your owner credential stays private.');</script>` : ''}`,
          base,
          "guestbook",
          String(config.theme),
          String(config.intro),
          env.PUBLIC_ORIGIN,
          path,
        );
      }
      if (env.ASSETS)
        return env.ASSETS.fetch(new Request(u.origin + path, req));
      return error("Page not found", 404);
    } catch (e) {
      return error(e instanceof Error ? e.message : "Request failed", 400);
    }
  },
} satisfies ExportedHandler<Env>;
declare const BUILD_SHA: string;
declare const MANIFEST: unknown;

export default {async fetch(req:Request,env:Env,context:ExecutionContext){
 const base=basePath(new URL(req.url),"guestbook");
 const probe=health(req,base+'/healthz',"guestbook",BUILD_SHA);if(probe)return probe;
 const response=await app.fetch(req,env);const event=postcardReceiptEvent(req,response,base)??pageEvent(req,response,base);
 if(event)publish(env,context,req,event);return response;
},async scheduled(_event:ScheduledController,env:Env,context:ExecutionContext){
 if(resourceEnabled(env))context.waitUntil(purgeEnquiries(env.DB));
}} satisfies ExportedHandler<Env>;
