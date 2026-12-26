import { itemSelection, selectionResult } from './item-selection.ts';
import { checkMessage, openMessages, ticket } from './open-message.ts';
import { error, escape, html, json, limited, readJSON, text } from './common.ts';
import { resourceConfiguration, object, type ResourceConfiguration } from './resource-config.ts';
import { sanitisePNG } from './png.ts';
import { postcardForm } from './postcard-form.ts';
import { lineageEligibleSQL, lineageMediaAllowed, resourceRestoreEligibleSQL } from './resource-lineage.ts';
import { resourceEnabled, resourceMediaKey, type ResourceEnv, type ResourceRow } from './resources.ts';

interface PublicResource extends ResourceRow {
  config_json: string;
  config_revision: number;
  current_config: string;
}
interface ResourceItem {
  id: string;
  caption: string;
  author: string;
  revision: number;
  synthetic: number;
}

// Notes keep the provider thumbnail for integrations. On the wall the message
// itself is the content, and the generic app icon is never a visitor photo.
function entryLabel(item: ResourceItem) {
  const label = item.synthetic ? 'Fictional example' : item.id.startsWith('note-') ? 'Message' : '';
  return label ? `<span class="entry-label">${label}</span>` : '';
}

// Contribution availability belongs to the resource and its current active
// configuration. It is a small, versioned public contract so a composed app can
// offer the real guestbook form only while that guestbook accepts postcards.
const invitationLimits = { message: 160, alias: 60, width: 1200, height: 900, bytes: 100000 } as const;
export const pendingLimit = 16, itemLimit = 200;
type InvitationState = 'open' | 'paused' | 'closed' | 'full';
async function invitationState(env: ResourceEnv, resource: Pick<PublicResource, 'id' | 'paused'>, current: ResourceConfiguration): Promise<InvitationState> {
  if (resource.paused) return 'paused';
  if (current.guestAccess !== 'postcards') return 'closed';
  const counts = await env.DB.prepare(`SELECT SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending, COUNT(*) AS total
    FROM guestbook_resource_items WHERE resource_id=? AND status!='deleted'`)
    .bind(resource.id).first<{ pending: number | null; total: number }>();
  return (counts?.pending ?? 0) >= pendingLimit || (counts?.total ?? 0) >= itemLimit ? 'full' : 'open';
}
async function invitationFor(env: ResourceEnv, resource: PublicResource, current: ResourceConfiguration, url: URL, base: string) {
  const state = await invitationState(env, resource, current);
  // The guest code and owner credential never appear here. A visitor still gets
  // the contribution page as its own app-owned route.
  const revision = resource.active_revision!;
  return {
    version: 1,
    kind: 'postcard',
    state,
    accepts: state === 'open',
    configuration: revision,
    contribute: `${url.origin}${base}/r/${resource.id}/c/${revision}/contribute`,
    collection: `${url.origin}${base}/r/${resource.id}/c/${revision}/`,
    limits: invitationLimits,
  };
}
const itemView = (item: ResourceItem, url: URL, base: string, resource: PublicResource) => ({
  contract: 1,
  provider: 'guestbook',
  resource: resource.id,
  id: item.id,
  revision: item.revision,
  title: item.caption,
  description: item.author,
  visibility: 'public',
  url: `${url.origin}${base}/r/${resource.id}/c/${resource.config_revision}/item/${item.id}`,
  image: `${url.origin}${base}/r/${resource.id}/media/${item.id}`,
  synthetic: Boolean(item.synthetic),
});

async function submitResourcePostcard(req: Request, env: ResourceEnv, resource: PublicResource, current: ResourceConfiguration): Promise<Response> {
  if (req.headers.get('Origin') !== new URL(req.url).origin) return error('Open this guestbook before sending a postcard.', 403);
  if (current.guestAccess !== 'postcards' || resource.paused) return error('Guest messages are closed for now.', 403);
  if (await limited(req, env, `resource:${resource.id}:guest-attempt`, 6)) return error('Too many attempts. Keep your message and try later.', 429);
  const open = openMessages(env, resource);
  const raw: unknown = await readJSON(req, open ? 4096 : 150000);
  const fields = open ? ['ticket','caption','author','consent'] : ['code','caption','author','consent','png'];
  if (!object(raw) || Object.keys(raw).length !== fields.length || Object.keys(raw).some(key => !fields.includes(key))) return error('Check the form and send only the requested fields.');
  if (!open && raw.code !== 'hunter2') return error('That guest code did not fit. Your message is still here.', 403);
  if (raw.consent !== true) return error('Confirm you want to submit this message for possible publication.');
  const caption = text(raw.caption, 160), author = text(raw.author, 60);
  if (!caption || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(caption + author)) return error('Write a short message using ordinary text.');
  const reservation = open ? await checkMessage(env, new URL(req.url).origin, raw.ticket, caption, author) : null;
  if (reservation instanceof Response) return reservation;
  let retain = false;
  try {
    let cleaned;
    if (open) {
      // Text-only notes still need a trusted thumbnail for the photo provider.
      const icon = await env.ASSETS?.fetch(new URL('/brand/herethere-icon-20261018-192.png', req.url));
      if (!icon?.ok) return error('Cannot prepare the guestbook entry. Please try again later.', 503);
      cleaned = await sanitisePNG(new Uint8Array(await icon.arrayBuffer()));
    } else {
      if (typeof raw.png !== 'string' || raw.png.length > 140000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw.png)) return error('The postcard image is too large or invalid.');
      cleaned = await sanitisePNG(Uint8Array.from(atob(raw.png), char => char.charCodeAt(0)));
    }
    if (cleaned.bytes.length > 100000 || cleaned.width > 1200 || cleaned.height > 900) return error('Use a postcard image up to 1200 × 900 pixels and 100 KB.');
    if (await limited(req, env, `resource:${resource.id}:guest-submit`, 2)) return error('You can send two messages every 15 minutes. Keep your message and try later.', 429);
    const day = Math.floor(Date.now() / 86400000);
    const admitted = await env.DB.prepare('INSERT INTO rate_limits(id,n,expires) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET n=n+1 WHERE n<8 RETURNING n')
      .bind(`resource:${resource.id}:guest-day:${day}`, (day + 1) * 86400000).first();
    if (!admitted) return error('Today’s message limit is reached. Keep your message and try tomorrow.', 429);
    const id = (open ? 'note-' : '') + crypto.randomUUID(), key = resourceMediaKey(resource.id, id);
    let insertionAttempted = false;
    try {
      await env.MEDIA.put(key, cleaned.bytes, { httpMetadata: { contentType: 'image/png' } });
      // The current active configuration and safety controls are authoritative,
      // even when the visitor opened an older activated configuration URL.
      insertionAttempted = true;
      retain = true;
      const inserted = await env.DB.prepare(`INSERT INTO guestbook_resource_items(id,resource_id,caption,author,status)
        SELECT ?,?,?,?,'pending' WHERE EXISTS(
          SELECT 1 FROM guestbook_resources r JOIN guestbook_resource_configs c ON c.resource_id=r.id AND c.revision=r.active_revision
          WHERE r.id=? AND r.active_revision=? AND r.visible=1 AND r.paused=0 AND json_extract(c.config_json,'$.guestAccess')='postcards')
        AND (SELECT COUNT(*) FROM guestbook_resource_items WHERE resource_id=? AND status='pending')<16
        AND (SELECT COUNT(*) FROM guestbook_resource_items WHERE resource_id=? AND status!='deleted')<200 RETURNING id`)
        .bind(id, resource.id, caption, author, resource.id, resource.active_revision, resource.id, resource.id).first();
      if (!inserted) {
        retain = false;
        await env.MEDIA.delete(key);
        return error('This guestbook is closed or its review queue is full. Keep your message and try later.', 409);
      }
      return json({ id, resource: resource.id, status: 'pending', message: 'Your message is with the owner. It stays private unless they approve it.' }, 201);
    } catch {
      if (insertionAttempted) {
        try {
          const committed = await env.DB.prepare('SELECT id FROM guestbook_resource_items WHERE resource_id=? AND id=? AND caption=? AND author=?')
            .bind(resource.id, id, caption, author).first();
          if (committed) return json({ id, resource: resource.id, status: 'pending', message: 'Your message is with the owner. It stays private unless they approve it.' }, 201);
        } catch { /* An unavailable reconciliation read cannot prove rollback. */ }
        // A failed database acknowledgement may follow a committed insert. Keep
        // its private scoped object while the outcome is unknown; deleting it
        // would destroy a potentially accepted contribution.
        return json({ id, resource: resource.id, outcome: 'unknown', message: 'Your message may already be waiting for review. Keep your message and check before sending it again.' }, 503);
      }
      try { await env.MEDIA.delete(key); } catch { /* No item grants access to an uncommitted object. */ }
      return error('The message could not be stored. Keep your message and check before retrying.', 503);
    }
  } finally {
    if (reservation && !retain) await reservation();
  }
}

export async function resourcePublicRoute(req: Request, env: ResourceEnv, base: string, path: string): Promise<Response> {
  try {
    if (!resourceEnabled(env)) return error('This guestbook is unavailable.', 404);
    const match = path.match(/^\/r\/([a-z0-9-]{6,64})(?:\/c\/([1-9][0-9]{0,9}))?(\/.*)?$/);
    if (!match) return error('This guestbook is unavailable.', 404);
    const id = match[1]!, revision = match[2] ? Number(match[2]) : null, tail = match[3] ?? '/';
    const row = await env.DB.prepare(`SELECT r.*,c.config_json,c.revision AS config_revision,a.config_json AS current_config
      FROM guestbook_resources r JOIN guestbook_resource_configs a ON a.resource_id=r.id AND a.revision=r.active_revision
      JOIN guestbook_resource_configs c ON c.resource_id=r.id AND c.revision=COALESCE(?,r.active_revision)
      WHERE r.id=? AND r.account_id=? AND r.environment=? AND r.visible=1 AND c.activated_at IS NOT NULL AND ${resourceRestoreEligibleSQL('r')}
        AND NOT EXISTS(SELECT 1 FROM guestbook_resource_items restored WHERE restored.resource_id=r.id AND restored.status!='deleted' AND NOT (${lineageEligibleSQL('restored')}))`)
      .bind(revision, id, env.RESOURCE_ACCOUNT_ID!, env.RESOURCE_ENVIRONMENT!).first<PublicResource>();
    if (!row) return error('This guestbook is unavailable.', 404);
    const saved = resourceConfiguration(JSON.parse(row.config_json) as unknown);
    const loftwah = id === '2056b6dd-bd53-4fe0-afeb-d2985cd417c4' && row.config_revision === 11 &&
      saved.title === 'Fictional Trail Postcards' &&
      saved.intro === 'Invented field notes and postcards for the App Composer demonstration.';
    const config = loftwah ? { ...saved, title: 'Loftwah’s guestbook', intro: 'Where did you find Loftwah? Leave a message about the song, game or project that brought you here.' } : saved;
    const profile = loftwah ? `<a href="${base ? '/showcase/' : 'https://showcase.loftwah.com/'}">Back to Loftwah’s profile</a>` : '';
    const current = resourceConfiguration(JSON.parse(row.current_config) as unknown);
    const resourceBase = `${base}/r/${id}`, publicBase = `${resourceBase}/c/${row.config_revision}`, url = new URL(req.url);
    if (tail === '/api/guest-postcard' && req.method === 'POST') return await submitResourcePostcard(req, env, row, current);
    if (req.method !== 'GET') return error('This public route is read-only.', 405);
    if (tail === '/' && revision === null) return new Response(null, { status: 302, headers: { Location: publicBase + '/', 'Cache-Control': 'no-store' } });
    if (tail === '/api/invitation') {
      const invitation = await invitationFor(env, row, current, url, base);
      const response = json({ contract: 1, provider: 'guestbook', resource: id, invitation });
      response.headers.set('Guestbook-Submission', !invitation.accepts ? 'closed' :
        openMessages(env, row) ? 'submit-message' : 'submit-postcard');
      return response;
    }
    const media = tail.match(/^\/media\/([a-z0-9-]{6,64})$/);
    if (media) {
      const item = await env.DB.prepare(`SELECT id FROM guestbook_resource_items i WHERE resource_id=? AND id=? AND status='approved' AND ${lineageEligibleSQL('i')}`).bind(id, media[1]!).first();
      const object = item ? await env.MEDIA.get(resourceMediaKey(id, media[1]!)) : null;
      return object && await lineageMediaAllowed(env, id, media[1]!, true) ? new Response(object.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } }) : error('This image is unavailable.', 404);
    }
    const detail = tail.match(/^\/(api\/items|item)\/([a-z0-9-]{6,64})$/);
    if (detail) {
      const item = await env.DB.prepare(`SELECT id,caption,author,revision,synthetic FROM guestbook_resource_items i WHERE resource_id=? AND id=? AND status='approved' AND ${lineageEligibleSQL('i')}`).bind(id, detail[2]!).first<ResourceItem>();
      if (!item) return error('This contribution is not public.', 404);
      if (detail[1] === 'api/items') return json(itemView(item, url, base, row));
      const message = item.id.startsWith('note-');
      const title = item.synthetic ? `Fictional example · ${item.caption}` : item.caption;
      return html(title, `<a href="${publicBase}/#collection">Back to ${escape(config.title)}</a>
        <article class="entry-detail${message ? ' guest-note' : ''}">
          ${entryLabel(item)}<h1>${escape(item.caption)}</h1>
          ${message ? '' : `<img class="detail-media" src="${resourceBase}/media/${item.id}" alt="${escape(item.caption)}" width="1200" height="900">`}
          <p>${escape(item.author)}</p>
        </article>`, base, 'guestbook', config.theme, item.caption, url.origin, path, url.origin, config.title);
    }
    if (tail === '/contribute') {
      const state = await invitationState(env, row, current);
      const closed = state === 'full'
        ? '<h1>The review queue is full</h1><p>The owner is working through the messages already waiting. You can still browse the approved collection; try again later.</p>'
        : '<h1>Messages are closed</h1><p>You can still browse the approved collection.</p>';
      return html(config.title, `<div class="postcard-return"><a href="${publicBase}/">Back to ${escape(config.title)}</a>${profile}</div>${state === 'open' ? postcardForm(resourceBase, base, 'Ask the owner for the guest code.', openMessages(env, row) ? await ticket(env, url.origin) : '') : closed}`, base, 'guestbook', config.theme, 'Leave a message for the owner to review.', url.origin, path, url.origin, config.title);
    }
    const ids = tail === '/api/items' ? itemSelection(req) : [];
    if (!ids) return error('Invalid item selection.', 400);
    const filter = ids.length ? ' AND i.id IN (SELECT value FROM json_each(?))' : '';
    const items = await env.DB.prepare(`SELECT id,caption,author,revision,synthetic FROM guestbook_resource_items i WHERE resource_id=? AND status='approved' AND ${lineageEligibleSQL('i')}${filter} ORDER BY created_at DESC,id LIMIT 100`).bind(id, ...(ids.length ? [JSON.stringify(ids)] : [])).all<ResourceItem>();
    if (tail === '/api/items') {
      const visible = items.results.map(item => itemView(item, url, base, row));
      return json({ contract: 1, provider: 'guestbook', resource: id, items: visible, ...selectionResult(ids, visible) });
    }
    if (tail !== '/') return error('Page not found.', 404);
    const state = await invitationState(env, row, current);
    const invitation = state === 'open'
      ? `<a class="button" href="${publicBase}/contribute">Leave a message</a>`
      : state === 'full' ? 'The review queue is full right now. Try again later.' : 'Guest messages are closed for now.';
    return html(config.title, `<section class="collection-hero" aria-labelledby="collection-title">
      <div class="collection-copy"><p class="collection-kicker">Here / there · Guestbook</p>
        <h1 id="collection-title">${escape(config.title)}</h1><p class="lede">${escape(config.intro)}</p>
        <div class="collection-actions">${invitation}${profile}</div>
        ${state === 'open' && !openMessages(env, row) ? '<p class="collection-note">Use the code from the owner to send a message. Only approved messages appear here.</p>' : ''}
      </div>
      <figure><img class="collection-art" src="${base}/brand/herethere-art-v4-960.webp" width="960" height="960" alt="Illustration of an alien pinning a postcard on a wall."></figure>
    </section>
    <section class="collection-section" id="collection" aria-label="Published contributions">
      <div class="collection-heading"><h2>From the guestbook</h2></div>
      ${items.results.length > 1 ? `<div class="gallery-controls"><label>Find a message or postcard<input id="gallery-search" type="search" placeholder="Words or name" autocomplete="off"></label></div>
        <p id="gallery-count" class="small" role="status" aria-live="polite"></p>
        <p id="gallery-empty" class="gallery-empty" hidden>No matches. Try a different word or name.</p>` : ''}
      ${items.results.length ? `<div class="gallery ${config.layout}">${items.results.map(item => {
        const message = item.id.startsWith('note-');
        return `<article data-gallery-item${message ? ' class="guest-note"' : ''}>
          <a href="${publicBase}/item/${item.id}">
            ${message ? '' : `<img src="${resourceBase}/media/${item.id}" alt="${escape(item.caption)}" width="1200" height="900" loading="lazy">`}
            ${entryLabel(item)}<h3>${escape(item.caption)}</h3>
          </a><p>${escape(item.author)}</p>
        </article>`;
      }).join('')}</div>` : `<p>No messages have been published yet.</p>${loftwah ? `<a href="${base}/#collection">See sample messages</a>` : ''}`}
    </section>`,
      base, 'guestbook', config.theme, config.intro, url.origin, path, url.origin, config.title);
  } catch {
    return error('This guestbook could not be opened. Try again later.', 503);
  }
}
