import { postageStyle } from "./postage.ts";
export interface BaseEnv {
  DB: D1Database;
  OWNER_API_TOKEN: string;
  PUBLIC_ORIGIN: string;
  OWNER_STUDIO_URL?: string;
}
export const escape = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
export const error = (message: string, status = 400) =>
  json({ error: message }, status);
const hex = (a: ArrayBuffer) =>
  Array.from(new Uint8Array(a), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
export async function sign(value: string, key: string) {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(
    await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(value)),
  );
}
export async function authorised(req: Request, env: BaseEnv, name: string) {
  if (!env.OWNER_API_TOKEN) return false;
  const b = req.headers.get("Authorization");
  if (b?.startsWith("Bearer ")) {
    const lhs = await sign(b.slice(7), env.OWNER_API_TOKEN);
    const rhs = await sign(env.OWNER_API_TOKEN, env.OWNER_API_TOKEN);
    return lhs === rhs;
  }
  const raw = req.headers
    .get("Cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + "="))
    ?.slice(name.length + 1);
  if (!raw) return false;
  const [expiry, nonce, signature] = raw.split(".");
  return (
    Number(expiry) > Date.now() &&
    Number(expiry) < Date.now() + 86400001 &&
    signature === (await sign(expiry + "." + nonce, env.OWNER_API_TOKEN))
  );
}
export async function sessionCookie(env: BaseEnv, name: string, base: string) {
  const v = Date.now() + 8 * 3600000 + "." + crypto.randomUUID();
  return (
    name +
    "=" +
    v +
    "." +
    (await sign(v, env.OWNER_API_TOKEN)) +
    "; HttpOnly; Secure; SameSite=Strict; Path=" +
    (base || "/") +
    "; Max-Age=28800"
  );
}
export async function limited(
  req: Request,
  env: BaseEnv,
  action: string,
  max = 15,
) {
  const ip = req.headers.get("CF-Connecting-IP") ?? "local";
  const bucket = Math.floor(Date.now() / 900000);
  const key =
    action +
    ":" +
    hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip))) +
    ":" +
    bucket;
  const row = await env.DB.prepare(
    "INSERT INTO rate_limits (id,n,expires) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET n=n+1 RETURNING n",
  )
    .bind(key, (bucket + 1) * 900000)
    .first<{ n: number }>();
  await env.DB.prepare("DELETE FROM rate_limits WHERE expires < ?")
    .bind(Date.now())
    .run();
  return (row?.n ?? 999) > max;
}
export async function readJSON(req: Request, max = 8192): Promise<any> {
  if (Number(req.headers.get("Content-Length") ?? 0) > max)
    throw new Error("Request is too large");
  const reader = req.body?.getReader();
  let size = 0;
  const chunks = [];
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw new Error("Request is too large");
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
export function text(v: unknown, max = 240) {
  if (typeof v !== "string" || v.length > max)
    throw new Error("Text must be at most " + max + " characters");
  return v.trim();
}
export function safeURL(v: unknown) {
  const u = new URL(String(v));
  if (u.protocol !== "https:" || u.username || u.password)
    throw new Error("Use a public HTTPS destination");
  return u.href;
}
export function basePath(url: URL, app: string) {
  return url.pathname === "/" + app || url.pathname.startsWith("/" + app + "/")
    ? "/" + app
    : "";
}
export async function settings(
  env: BaseEnv,
  defaults: Record<string, unknown>,
) {
  const r = await env.DB.prepare(
    "SELECT value FROM settings WHERE id='config'",
  ).first<{ value: string }>();
  return { ...defaults, ...(r ? JSON.parse(r.value) : {}) };
}
export const style = `${postageStyle}
@font-face{font-family:Space;src:url('/brand/space-latin-20261018.woff2') format('woff2');font-weight:300 700;font-display:swap}*{box-sizing:border-box}body{margin:0;background:#f4f0e7;color:#20241e;font:17px/1.55 system-ui,sans-serif}body.midnight{background:#17201b;color:#f4f0e7}header,main,footer{max-width:1240px;margin:auto;padding:24px 36px}header{display:flex;justify-content:space-between;align-items:center;gap:16px}a{color:inherit;text-decoration:none;font-weight:600}h1,h2,h3{font-family:Space,system-ui;line-height:1.1;letter-spacing:-.025em}h1{font-size:clamp(3rem,7vw,6rem);font-weight:600;margin:32px 0 18px;max-width:14ch}h2{font-size:2rem;margin-top:48px}p{max-width:68ch}.lede{font-size:1.3rem;max-width:42ch;margin-bottom:36px}nav{display:flex;gap:20px;flex-wrap:wrap}.gallery{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px;margin:36px 0}.gallery img{width:100%;height:310px;object-fit:cover;border-radius:12px;display:block}.gallery h3{margin:16px 0 8px;font-size:1.4rem}.editorial{grid-template-columns:repeat(2,minmax(0,1fr))}.editorial img{height:430px}button,.button{display:inline-block;cursor:pointer;padding:12px 20px;border:0;border-radius:8px;background:#244c3d;color:#fff;font:inherit;text-decoration:none;min-height:48px}button.secondary{background:#dfdacd;color:#20241e}input,textarea,select{display:block;width:100%;max-width:560px;font:inherit;padding:12px;border:1px solid #728074;border-radius:6px;margin:6px 0 24px;background:#fff;color:#18291e}label{display:block;margin:12px 0}.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}article{min-width:0}.small{font-size:.88rem}form{margin:28px 0}fieldset{border:1px solid #879183;padding:20px;max-width:650px}legend{padding:0 8px}.message{padding:12px 0;min-height:36px}:focus-visible{outline:3px solid #e85d32;outline-offset:4px}.badge{padding:5px 10px;background:#e3ddcb;color:#31382f;font-size:.83rem;border-radius:5px}.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:white;padding:12px;z-index:4}footer{margin-top:48px;font-size:.9rem}dialog{max-width:90vw;border:none;border-radius:12px}dialog img{max-width:75vw;max-height:70vh}img{max-width:100%}@media(max-width:700px){header,main,footer{padding:20px}.gallery,.editorial{grid-template-columns:1fr}.gallery img{height:auto;aspect-ratio:4/3}h1{margin-top:20px}nav{gap:12px}header{align-items:flex-start}h1{font-size:3.2rem}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
:root{color-scheme:dark;--bg:#17181b;--fg:#f2f3f5;--muted:#afb3bb;--surface:#23252a;--field:#1d1f23;--border:#444952;--control:#797f8a;--accent:var(--composer-accent)}:root[data-theme=light]{color-scheme:light;--bg:#fff;--fg:#22252b;--muted:#5c616a;--surface:#f2f2f2;--field:#fff;--border:#d2d2d2;--control:#777;--accent:var(--composer-accent)}body,body.midnight{background:var(--bg);color:var(--fg);font-size:16px}header,main,footer{max-width:1248px;padding:24px 32px}header{flex-wrap:wrap;border-color:var(--border)}header>a{text-decoration:none;font-family:Space,sans-serif;font-size:22px}h1{font-size:3.5rem;max-width:18ch;margin:28px 0 18px}h2{font-size:1.6rem}main{padding-top:36px}.lede{font-size:20px;color:var(--muted);max-width:58ch}.small{color:var(--muted)}input,textarea,select{background:var(--field);color:var(--fg);border-color:var(--control)}button,.button{background:var(--composer-action);color:var(--composer-on-action);font-size:15px;font-weight:600}:root[data-theme=light] button:not(.secondary),:root[data-theme=light] .button{color:var(--composer-on-action)}button.secondary{background:var(--surface);color:var(--fg);border:1px solid var(--control)}.badge{background:var(--surface);color:var(--muted)}.gallery{gap:28px;margin:32px 0 40px}.gallery img{height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:8px}.editorial img{aspect-ratio:4/3}.gallery article{padding-bottom:20px;}.gallery h3{font-size:20px}.gallery a{text-decoration:none}.gallery a:hover h3{text-decoration:none}footer{border-color:var(--border);color:var(--muted)}:focus-visible{outline-color:var(--composer-focus)}button:not(.secondary):hover,.button:not(.secondary):hover{background:var(--composer-action-hover)}button:not(.secondary):active,.button:not(.secondary):active{background:var(--composer-action-pressed)}.row{gap:12px}.mini-cover{height:auto;display:block;width:100%;max-height:340px;object-fit:cover;aspect-ratio:2.6;border-radius:8px;margin:24px 0 32px}@media(max-width:740px){header,main,footer{padding:20px}h1{font-size:2.5rem;max-width:16ch}main{padding-top:24px}.lede{font-size:18px}.mini-cover{aspect-ratio:1.7;max-height:none}}
header{gap:16px 24px}header nav{gap:8px 20px}header nav a{display:inline-flex;align-items:center;min-height:44px;white-space:nowrap}header nav a[aria-current]{color:var(--accent);text-decoration-thickness:2px}.composition-home{white-space:nowrap;line-height:1.2}.composition-home span{display:block;font:13px/1.5 system-ui;color:var(--muted);margin-top:4px}h1{max-width:24ch;font-size:clamp(2.5rem,4.5vw,3.5rem);text-wrap:balance}header .app-tools{margin-left:auto;flex-wrap:nowrap}.detail-media{display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:contain;background:var(--surface);border-radius:8px}.app-tools kbd{display:none}@media(max-width:1100px){header{align-items:flex-start}header nav{order:3;width:100%}}@media(max-width:600px){header,main,footer{padding:18px 20px}header{gap:12px}header .app-tools{width:100%;margin-left:0;justify-content:flex-start;gap:8px;flex-wrap:wrap}header .app-tools a{display:none}header>a:not(.composer-return--secondary){width:auto}header nav{gap:8px 18px}header nav a{font-size:14px}main{padding-top:24px}.gallery{gap:24px}}
.about-app{margin:40px 0 12px;padding-top:20px}.about-app summary{cursor:pointer;font-weight:600;min-height:44px;padding:8px 0}.gallery-controls{display:flex;gap:20px;max-width:760px;margin:28px 0 0}.gallery-controls label{flex:1;font-size:14px;margin:0}.gallery-controls input,.gallery-controls select{margin-bottom:12px;max-width:none}.gallery-empty{min-height:40px}.link-preview{min-height:180px;display:flex;flex-direction:column;justify-content:center;gap:12px;padding:28px;background:var(--surface);border-radius:8px;overflow-wrap:anywhere}.link-preview span{font-size:13px;color:var(--muted)}.link-preview strong{font:500 22px/1.3 Space,system-ui}.gallery a:focus-visible{display:block}@media(max-width:600px){.gallery-controls{flex-direction:column;gap:8px}}
.collection-hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:clamp(28px,5vw,64px);align-items:center;padding:20px 0 48px;}.collection-copy{min-width:0}.collection-kicker{font:600 13px/1.5 Space,system-ui;letter-spacing:.06em;color:var(--accent);margin:0 0 18px}.collection-hero h1{font-size:clamp(2.5rem,4.6vw,4.4rem);line-height:1.04;max-width:14ch;margin:0 0 24px;overflow-wrap:anywhere}.collection-hero .lede{font-size:clamp(18px,1.5vw,21px);margin:0 0 24px;line-height:1.55}.collection-hero figure{margin:0;min-width:0}.collection-art{display:block;width:100%;height:auto;aspect-ratio:1/1;max-width:560px;border:1px solid var(--border);border-radius:6px}.collection-hero figcaption{font-size:12px;color:var(--muted);margin-top:10px}.collection-actions{display:flex;gap:12px 20px;align-items:center;flex-wrap:wrap}.collection-actions>a:not(.button){display:inline-flex;align-items:center;min-height:44px;font-size:14px}.collection-note{font-size:13px;color:var(--muted);margin:16px 0 0}.collection-heading{display:flex;justify-content:space-between;align-items:baseline;gap:20px;margin-top:36px}.collection-heading h2{margin:0;font-size:24px}.collection-heading p{margin:0;font-size:14px;color:var(--muted)}.collection-section{scroll-margin-top:24px}.studio-motion{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,380px);align-items:center;gap:clamp(24px,4vw,48px);padding:40px 0;}.studio-motion h2{margin:0 0 16px;font-size:24px}.studio-motion p{color:var(--muted);font-size:14px}.studio-motion a{display:inline-flex;align-items:center;min-height:44px;color:var(--fg);font-size:14px}.studio-motion video{display:block;width:100%;height:auto;aspect-ratio:896/498;border:1px solid var(--border);border-radius:6px;background:var(--surface)}@media(max-width:700px){.studio-motion{grid-template-columns:1fr}.studio-motion video{max-width:480px}}.collection-context{padding:20px 0 0;font-size:14px;color:var(--muted)}.collection-context p{max-width:74ch}.collection-context a{color:var(--fg)}.collection-section .gallery-controls{margin-top:20px}.collection-section .gallery{margin-top:24px}.collection-empty{padding:32px;background:var(--surface);border:1px solid var(--border);border-radius:8px;grid-column:1/-1}.collection-empty h3{margin:0 0 12px}.collection-empty p{margin:0}.collection-empty p+p{margin-top:16px}.collection-empty .button{margin-top:4px}
@media(max-width:820px){.collection-hero{grid-template-columns:1fr;gap:28px;padding-top:12px;padding-bottom:28px}.collection-hero h1{max-width:20ch;font-size:clamp(2.5rem,7vw,3.8rem)}.collection-hero .lede{max-width:52ch}.collection-hero figure{max-width:560px}.collection-heading{align-items:flex-start;flex-direction:column;gap:8px;margin-top:28px}.collection-empty{padding:24px}}
h1,h2,h3,p,header>a:first-child{overflow-wrap:anywhere}header>a:first-child{min-width:0}
.postcard-workbench{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(24px,4vw,48px);max-width:1060px;align-items:start}
.postcard-workbench fieldset{min-width:0;margin:0;border-color:var(--border);border-radius:14px}
.postcard-workbench form{margin:0}
.postcard-workbench label:not(.postcard-consent){font-weight:600}
.postcard-workbench input,.postcard-workbench textarea{max-width:none;margin-bottom:8px}
.postcard-workbench .small{margin-top:0}
.postcard-preview{margin:0;position:sticky;top:24px;min-width:0;scroll-margin-block:16px}
.postcard-preview figure{margin:0}
#photo-framing{margin-top:10px}
#photo-framing .postcard-consent{margin-bottom:0}
#photo-pan{margin:0;padding:8px 12px;border-radius:8px;background:var(--surface)}
#photo-pan .small{display:flex;justify-content:space-between;margin:0}
#photo-position{display:block;width:100%;padding:0;min-height:44px;margin:0;accent-color:var(--accent)}
.postcard-preview canvas{display:block;width:100%;height:auto;border:1px solid var(--border);border-radius:8px}
.postcard-preview figcaption{font-size:14px;color:var(--muted);margin-top:12px}
.postcard-preview-controls,.postcard-actions{background:var(--surface);border:1px solid var(--control);border-radius:14px;padding:10px 14px}
.postcard-preview-controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;margin-bottom:12px}
.postcard-preview-controls h2{font-size:1.18rem;margin:0}
.postcard-preview-controls button{padding:8px 14px;min-height:44px}
.postcard-preview-controls button[aria-pressed=true]{border-color:var(--fg);box-shadow:inset 0 0 0 1px var(--fg)}
.postcard-preview-link{display:inline-flex;min-height:44px;align-items:center;text-decoration:underline;text-underline-offset:4px;scroll-margin-block:16px}
.postcard-consent{display:flex;align-items:flex-start;gap:12px;margin:0 0 12px;padding-block:8px;min-height:44px;cursor:pointer}
.postcard-consent input{width:20px;height:20px;flex:none;margin:3px 0 0}
.postcard-workbench button:disabled{opacity:.72;cursor:default}
#postcard-status{overflow-wrap:anywhere;scroll-margin-block:16px}
#postcard-status:not(:empty){padding:12px 14px;background:var(--surface);border:1px solid var(--control);border-radius:8px}
header .app-tools,.review-actions,.postcard-return,.gallery-controls {
  background:var(--surface);color:var(--fg);padding:6px;border-radius:16px
}
header .app-tools button {border-radius:11px;min-height:44px;min-width:44px}
header .app-tools button[data-book-solid][aria-pressed=true],
.postcard-preview-controls button[aria-pressed=true]{background:var(--fg);color:var(--surface)}
.review-actions,.gallery-controls,.postcard-return{padding:12px}
.review-actions summary {display:flex;align-items:center;min-height:44px}
@media(max-width:540px) {
  body header.app-header:not(.mounted-reader),body header.app-header.mounted-reader{flex-wrap:wrap;gap:10px}
  body header.app-header .guestbook-brand {flex:1 1 126px}
  body header.app-header .app-tools {margin-inline-start:0}
  header .app-tools button {padding-inline:8px}
}
@supports ((backdrop-filter:blur(12px)) or (-webkit-backdrop-filter:blur(12px))){
  @media screen and (prefers-reduced-transparency:no-preference) and (prefers-contrast:no-preference) and (forced-colors:none){
    :root:not([data-book-solid]) :is(header .app-tools,.gallery-controls,.postcard-preview-controls,.postcard-actions,.postcard-return,.review-actions){
      background:color-mix(in srgb,var(--surface) 92%,transparent);
      -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)
    }
  }
}
@media(forced-colors:active) {
  header button[data-book-solid][aria-pressed=true] {border:3px double Highlight}
}
@media(max-width:820px){.postcard-workbench{grid-template-columns:minmax(0,1fr)}.postcard-preview{position:static}.postcard-workbench fieldset{padding:16px}}
@media(forced-colors:active){
  .postcard-preview-controls button[aria-pressed=true]{border:2px solid Highlight}
  .postcard-preview-link:focus-visible,.postcard-preview:focus-visible{outline-color:Highlight}
}

@media (max-width: 700px) {
  .mounted-reader .guestbook-brand {
    flex: 1 1 0;
    min-width: 0;
  }

  .mounted-reader .guestbook-brand strong {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .mounted-reader .app-tools {
    flex: none;
    width: auto;
  }
}

@media (max-width: 400px) {
  header.app-header.mounted-reader .app-tools [data-open-apps] {
    padding-inline: 8px;
  }

  header.app-header.mounted-reader nav {
    column-gap: 12px;
  }
}

@media (max-width: 340px) {
  header.app-header.mounted-reader .guestbook-brand strong {
    font-size: 18px;
  }
}

/* The refraction lives in the interface, outside the artwork and export surfaces. */

@media screen {
  main:has(.collection-hero), main:has(.postcard-workbench) { padding-top: 20px; }
  :root .collection-hero {
    grid-template-columns: minmax(0, 1fr) minmax(16rem, 35%);
    padding: clamp(22px, 3vw, 40px);
    gap: clamp(20px, 4vw, 64px);
    border-radius: 34px;
  }
  .collection-hero .collection-copy h1 { font-size: clamp(3.2rem, 5.7vw, 5.2rem); line-height: .98; max-width: 15ch; }
  .collection-hero .collection-copy :is(h1,.lede,.collection-kicker) { margin-bottom: 16px; }
  .collection-hero .collection-copy .lede { font-size: clamp(17px,1.6vw,21px); max-width: 40ch; }
  .collection-hero figcaption { margin-top: 19px; }
  .collection-section:has(.gallery-controls) { display: grid; align-items: center; grid-template-columns: minmax(0,1fr) minmax(0,40%); gap: 10px 24px; margin-top: 28px; }
  .collection-section .collection-heading { display: block; margin: 0; }
  .collection-heading h2 { font-size: clamp(25px,3vw,40px); line-height: 1.12; letter-spacing: -.035em; margin-bottom: 7px; }
  .collection-section .gallery-controls { margin: 0; flex-flow: row wrap; align-items: end; gap: 8px; }
  .collection-section .gallery-controls label:has(#gallery-search) { flex: 1 1 12rem; }
  #contact-sheet { min-height: 44px; margin: 0; padding: 9px 12px; font-size: 14px; }
  #contact-sheet svg { vertical-align: middle; margin-right: 8px; }
  #contact-sheet[aria-pressed=true] { background: var(--fg); color: var(--bg); box-shadow: inset 0 2px 4px #0003; }
  .collection-section:has(#contact-sheet[aria-pressed=true]) .gallery { grid-template-columns: repeat(auto-fill,minmax(min(100%,max(125px,18%)),1fr)); gap: 12px; }
  .collection-section:has(#contact-sheet[aria-pressed=true]) .gallery article { padding: 7px; overflow-wrap: anywhere; }
  .collection-section:has(#contact-sheet[aria-pressed=true]) .gallery h3 { font-size: 16px; margin-block: 8px 4px; }
  .collection-section .gallery-controls label { margin: 0; min-width: 0; width: 100%; }
  .collection-section .gallery-controls input { margin-bottom: 0; }
  .collection-section :is(.gallery,#gallery-empty,#gallery-count) { grid-column: 1/-1; margin: 0; }
  .collection-section .gallery { margin-top: 4px; }
  .collection-section .gallery article img { aspect-ratio: 4/3; }
  main:has(.postcard-workbench) h1 { margin: 14px 0 10px; line-height: 1; font-size: clamp(2.25rem,4.7vw,4rem); }
  main:has(.postcard-workbench) .lede { margin: 12px 0 18px; }
  .postcard-workbench { max-width: none; grid-template-columns: minmax(0,1.16fr) minmax(0,1fr); }
  .postcard-workbench fieldset .small { margin-bottom: 12px; }
  @media (max-width: 820px) {
    :root .collection-hero { grid-template-columns: minmax(0,1fr) 26%; gap: 12px; align-items: center; padding: 18px; }
    :root .collection-hero :is(figure,.collection-copy) { display: contents; }
    :root .collection-hero .collection-art { grid-column: 2; grid-row: 2; border-radius: 12px; }
    :root .collection-hero .collection-copy h1 { grid-column: 1; grid-row: 2; font-size: clamp(1.8rem,8.8vw,3.6rem); margin: 0; }
    :root .collection-hero :is(.collection-kicker,.lede,.collection-actions,.collection-note,figcaption) { grid-column: 1/-1; margin: 0; }
    :root .collection-hero .collection-kicker { grid-row: 1; }
    :root .collection-hero .collection-copy .lede { margin: 6px 0 0; }
    :root .collection-hero .collection-actions { gap: 2px 12px; }
    :root .collection-hero .collection-actions a { justify-content: center; width: 100%; text-align: center; }
    .collection-section:has(.gallery-controls) { grid-template-columns: minmax(0,1fr); margin-top: 22px; }
    .postcard-workbench { grid-template-columns: minmax(0,1fr); }
    .postcard-workbench fieldset { padding-block: 10px; }
    .postcard-workbench textarea { min-height: 5.8rem; height: 5.8rem; }
    .postcard-workbench label { margin-top: 0; }
    main:has(.postcard-workbench) .lede { font-size: 16px; }
  }
  @media (max-width: 540px) {
    header.app-header:not(.mounted-reader) { flex-wrap: nowrap; gap: 6px; padding-inline: 12px; }
    header.app-header:not(.mounted-reader) .guestbook-brand { min-width: 0; gap: 7px; }
    header.app-header:not(.mounted-reader) .guestbook-brand strong { font-size: 16px; line-height: 1.12; }
    header.app-header:not(.mounted-reader) .app-tools { flex-shrink: 0; }
  }
}

@media screen and (forced-colors: none) and (prefers-contrast: no-preference) {
  :root {
    --sky-base: #111b20;
    --wash: #153f48;
    --highlight: #8ceada;
    --panel: color-mix(in srgb, var(--sky-base) 92%, white);
    --float: 0 16px 38px -18px #0009;
    &[data-theme="light"] {
      --sky-base: #f5f9fa;
      --wash: #d3f0ed;
      --highlight: #095954;
      --panel: white;
      --float: 0 16px 38px -18px #19274238;
    }
    body {
      background-color: var(--sky-base);
      background-image:
        linear-gradient(transparent 40%, var(--sky-base) 99%),
        radial-gradient(ellipse 78% 88% at 80% 0%, var(--wash), transparent);
      background-size: 100% 48rem;
      background-repeat: no-repeat;
    }
    body > header { background: none; padding-block: 16px; }
    main h1 { text-wrap: balance; letter-spacing: -.04em; }
    main h2 { letter-spacing: -.025em; text-wrap: balance; }
    main :is(button, .button) { border-radius: 10px; }
    main :is(input:not([type=checkbox],[type=radio],[type=range]), textarea) { border-radius: 8px; }
    main summary { cursor: pointer; }
    main :is(button, .button):not(:disabled) { min-height: 42px; }
    @media (max-width: 640px) {
      body > header { padding-block: 12px; }
    }
    main .collection-hero { padding: 0; background: none; }
    .collection-hero .collection-kicker { color: var(--highlight); font-weight: 700; }
    .collection-hero .collection-copy h1 { font-family: Georgia,serif; font-weight: 500; font-size: clamp(3.4rem,6vw,5.75rem); letter-spacing: -.04em; }
    .collection-hero .collection-actions { gap: 12px 22px; align-items: center; }
    .collection-hero .collection-art { border-radius: 50% 50% 3px 3px; }
    .collection-hero figcaption { margin-top: 12px; line-height: 1.45; }
    .collection-section .gallery { gap: clamp(18px,3vw,38px); }
    .collection-section .gallery article { padding: clamp(9px,1vw,14px); background: white; color: #1b2226; box-shadow: var(--float); border-radius: 4px; }
    .collection-section .gallery article img { border-radius: 2px; }
    .collection-section .gallery article :is(h3,p) { padding-inline: 4px; color: #1b2226; }
    .collection-section .gallery article h3 { font: 600 1.35rem/1.25 Georgia,serif; margin-top: 16px; }
    .gallery-controls input { padding: 14px; border-radius: 10px; }
    .postcard-workbench fieldset { padding: clamp(16px,2.2vw,30px); background: var(--panel); border-radius: 12px; }
    @media (min-width:821px) {
      main .collection-hero { grid-template-columns: minmax(0,1fr) minmax(15rem,28%); gap: 6%; align-items: center; padding-block: 16px; }
      .collection-hero figure { margin: 0; }
      .collection-hero .collection-art { width: 100%; aspect-ratio: 1.1; object-fit: cover; }
    }
    @media (max-width:820px) {
      main .collection-hero .collection-copy h1 { font-size: clamp(2rem,9.4vw,3.8rem); }
      main .collection-hero .collection-art { border-radius: 50%; }
    }
  }
}

@media screen and (forced-colors: none) and (prefers-contrast: no-preference) {
  :root body :is(.collection-art, .studio-motion video, .collection-empty, fieldset, .postcard-preview canvas, .postcard-preview-controls, .postcard-actions, #postcard-status, dialog, kbd),
  :root body button:not([aria-pressed="true"], [aria-selected="true"], [aria-current], .selected, .active),
  #app-navigation button[data-close-apps] {
    border-color: transparent;
  }
}
@media screen {
  .postcard-workbench {display:block}
  .postcard-workbench fieldset {max-width:none}
  .postcard-grid {display:grid;grid-template-columns: minmax(0,1fr) minmax(0,1fr);gap:20px 36px;align-items:start}
  .postcard-grid .postcard-preview {grid-column:2;grid-row:1/3}
  .postcard-grid summary {min-height:44px;cursor:pointer;font-weight:650;padding-block:10px}
  .message-tools {display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:0 0 12px}
  .message-tools button {min-height:44px;padding:8px 12px}
  .message-tools [hidden] {display:none}
  .message-tools #copy-status:empty {display:none}
  .postcard-grid .postcard-actions {padding:20px}
  .postcard-grid .postcard-actions h2 {font-size:1.25rem;margin:0 0 12px}
  #save-postcard {margin:12px 16px 0 0}
  .postcard-preview figcaption {margin-bottom:6px}
  .review-summary {display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;min-height:44px}
  .review-summary a,.review-actions summary {display:flex;align-items:center;min-height:44px}
  .review-actions summary {cursor:pointer;text-decoration:underline;text-underline-offset:3px}
  .review-actions details {margin-top:14px;border-top:1px solid var(--border)}
  .review-actions .row {gap:8px;margin:10px 0}
  .review-actions .row button {flex:1;padding-inline:10px}
  .review-actions button[data-status="approved"] {background:#166054;color:#fff}
  .review-actions button[data-status="deleted"] {background:#92263c;color:#fff}
  .review-summary .badge {text-transform:capitalize}
  [data-review-state] h3 {overflow-wrap:anywhere}
  .entry-label {display:block;font-weight:700;font-size:14px;padding:10px 4px 0}
  .collection-section .gallery article .entry-label,.guest-note .entry-label {color:#166054}
  .collection-section .gallery article.guest-note,.entry-detail.guest-note {
    color:#1b2226;background:white;border-top:6px solid #166054;
    padding:clamp(16px,2vw,26px);overflow-wrap:anywhere;
  }
  .guest-note .entry-label {padding-top:0;display:flex;align-items:center;gap:10px}
  .guest-note .entry-label::after {content:"";flex:1;border-top:4px double #83b5aa}
  .guest-note :is(h1,h3) {white-space:pre-wrap;overflow-wrap:anywhere}
  .entry-detail {overflow-wrap:anywhere;margin:24px 0}
  .entry-detail.guest-note {max-width:44rem;border-radius:4px;box-shadow:var(--float)}
  .entry-detail.guest-note h1 {font:500 clamp(1.65rem,4vw,2.6rem)/1.25 Georgia,serif;color:inherit;letter-spacing:normal}
  .entry-detail.guest-note p {color:#344749}
  .collection-section .gallery article .example-label {display:block;color:#166054;font-size:14px;font-weight:700;padding:10px 4px 0}
  .postcard-return {display:flex;gap:6px 22px;flex-wrap:wrap}
  .postcard-return a {min-height:44px;display:inline-flex;align-items:center}
  @media(max-width:820px) {
    .postcard-grid {display:flex;flex-direction:column;gap:16px}
    .postcard-grid > * {width:100%;min-width:0}
    .postcard-grid .postcard-actions {padding:15px}
  }
}
`;
export function html(
  title: string,
  body: string,
  base: string,
  kind: string,
  theme = "daylight",
  description = "Independent mini-app. Original source, your configuration.",
  publicOrigin = "https://example.invalid",
  pagePath = "/",
  mediaOrigin = publicOrigin,
  brandTitle = title,
  status = 200,
) {
  const origin = new URL(publicOrigin).origin;
  const canonical = origin + base + (pagePath === "/" ? "/" : pagePath);
  const themeKey = base ? "composer-theme" : kind + ":reader-theme";
  const mountedReader = Boolean(base) && pagePath !== "/owner";
  const resourcePath = pagePath.match(/^\/r\/[a-z0-9-]+\/c\/[0-9]+\//)?.[0];
  const guestbookBrand = `<a class="brand guestbook-brand" href="${base}${resourcePath ?? "/"}"><img src="${base}/brand/herethere-icon-20261018-96.png" width="36" height="36" alt=""><strong>${escape(brandTitle)}</strong></a>`;
  const headerBrand = base && !mountedReader
    ? `<a class="composer-return composition-home" href="/"><img src="${base}/brand/composer-icon-20261022b-96.png" width="28" height="28" alt=""><span><span class="composer-name">App Composer</span><span class="composer-context">Here / there</span></span></a>`
    : guestbookBrand;
  const nonce = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  );
  return new Response(
    `<!doctype html><html lang="en" data-app="${kind}" data-theme-key="${themeKey}" data-theme="${theme === "midnight" ? "dark" : "light"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${escape(title)}</title><meta name="description" content="${escape(description)}"><link rel="canonical" href="${escape(canonical)}">${pagePath === "/owner" ? '<meta name="robots" content="noindex,nofollow">' : ""}<meta name="theme-color" content="#17181b"><script nonce="${nonce}">try{const saved=localStorage.getItem(${JSON.stringify(themeKey)});if(saved==="light"||saved==="dark")document.documentElement.dataset.theme=saved;if(localStorage.getItem("guestbook:postcard-solid")==="true")document.documentElement.toggleAttribute("data-book-solid",true);}catch{}</script><link rel="preload" href="${base}/brand/space-latin-20261018.woff2" as="font" type="font/woff2" crossorigin><link rel="icon" type="image/png" sizes="32x32" href="${base}/brand/herethere-icon-20261018-32.png"><link rel="icon" type="image/png" sizes="48x48" href="${base}/brand/herethere-icon-20261018-48.png"><link rel="apple-touch-icon" sizes="180x180" href="${base}/brand/herethere-icon-20261018-180.png"><meta property="og:type" content="website"><meta property="og:url" content="${escape(canonical)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(description)}"><meta name="twitter:image" content="${origin}${base}/brand/herethere-share-20261018.jpg"><meta name="twitter:image:alt" content="Here / there: collect photos and messages for owner approval. An alien visitor pins a postcard onto a wall of contributions."><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:image" content="${origin}${base}/brand/herethere-share-20261018.jpg"><meta property="og:image:alt" content="Here / there: collect photos and messages for owner approval. An alien visitor pins a postcard onto a wall of contributions."><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/jpeg"><link rel="stylesheet" href="${base}/brand/navigation.css"><link rel="stylesheet" href="${base}/brand/launcher.css"><style>${style.replaceAll("url('/brand/", `url('${base}/brand/`)}</style><link rel="stylesheet" href="${base}/brand/page-share.css"><link rel="stylesheet" href="${base}/brand/theme-control.css"></head><body class="${escape(theme)}"><a class="skip" href="#main">Skip to content</a><header${pagePath === "/owner" ? "" : ` class="app-header${mountedReader ? " mounted-reader" : ""}"`}>${headerBrand}${base || pagePath !== "/owner" ? "" : `<a class="composer-return composer-return--secondary" href="https://composer.loftwah.com/"><img src="${base}/brand/composer-icon-20261022b-96.png" width="28" height="28" alt=""><span>App Composer</span></a>`}${base || pagePath === "/owner" ? `<nav aria-label="${base ? "Collection navigation" : "App navigation"}">${base ? `<a href="/guestbook/" ${kind === "guestbook" ? 'aria-current="page"' : ""}>Here / there</a><a href="/showcase/" ${kind === "showcase" ? 'aria-current="page"' : ""}>Linkarooie</a>${mountedReader ? '<a href="/">App Composer</a>' : ""}` : '<a href="https://composer.loftwah.com/demo">Try the composition</a>'}${pagePath === "/owner" ? `<a href="${base}/owner" aria-current="page">Owner studio</a>` : ""}</nav>` : ""}<div class="app-tools"><button type="button" class="secondary" data-book-solid aria-label="Solid controls" aria-pressed="false" hidden>Solid</button><button type="button" class="secondary" data-open-apps aria-haspopup="dialog" title="Apps and shortcuts (Ctrl/Cmd+K)"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>Apps <kbd>⌘K / Ctrl K</kbd></button><button type="button" class="theme-control secondary" id="reader-theme" aria-label="Dark theme" aria-pressed="true" title="Switch to light theme"><svg data-theme-glyph="dark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg><svg data-theme-glyph="light" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg></button></div></header><dialog data-composer-home="https://composer.loftwah.com/" id="app-navigation" aria-labelledby="app-navigation-title"><div class="dialog-heading"><h2 id="app-navigation-title">Apps and shortcuts</h2><button type="button" data-close-apps autofocus>Close</button></div><label>Find an app or task<input type="search" placeholder="Search by name or task" autocomplete="off"></label><div class="launcher-feedback"><div class="launcher-filters" role="group" aria-label="Filter results"><button type="button" data-scope="all">All</button><button type="button" data-scope="apps">Apps</button></div><p class="small" role="status" aria-live="polite"></p><button type="button" data-reset-search hidden>Clear search</button></div><ul><li data-destination data-local-launcher-group="apps" data-catalogue="guestbook" data-keywords="guestbook photos postcards contribute moderation"><a href="${base ? "/guestbook/" : "https://guestbook.loftwah.com"}"><img src="${base}/brand/apps/herethere-small-20261018.webp" width="40" height="40" alt=""><span>Here / there<small>Photo guestbook</small></span></a></li><li data-destination data-local-launcher-group="apps" data-catalogue="showcase" data-keywords="showcase profile links collection"><a href="${base ? "/showcase/" : "https://showcase.loftwah.com"}"><img src="${base}/brand/apps/linkarooie-small-20261018.webp" width="40" height="40" alt=""><span>Linkarooie<small>Curated collection</small></span></a></li><li data-destination><a href="https://share.loftwah.com"><img src="${base}/brand/apps/linkcheck-small-20261018.webp" width="40" height="40" alt=""><span>Link Check<small>SEO and sharing</small></span></a></li><li data-destination><a href="https://ready.loftwah.com"><img src="${base}/brand/apps/hello-small-20261018.webp" width="40" height="40" alt=""><span>Hello World<small>Deployment reference</small></span></a></li><li data-destination><a href="https://ai.loftwah.com"><img src="${base}/brand/apps/carryforward-small-20261018.webp" width="40" height="40" alt=""><span>Carry / forward<small>Portable assistant memory</small></span></a></li><li data-destination><a href="https://ldraw.loftwah.com/"><img src="${base}/brand/apps/ldraw-tile-c9c2339a1296-d2e0dc4b-r2-96.webp" width="40" height="40" alt=""><span>LDraw<small>Editable diagrams</small></span></a></li><li data-destination><a href="https://composer.loftwah.com/ready">Get Ready<small>Composer task</small></a></li><li data-destination><a href="https://composer.loftwah.com/init">Init<small>Composer task</small></a></li></ul></dialog><main id="main">${body.replaceAll("<script>", '<script nonce="' + nonce + '">')}${pagePath === "/" ? '<details class="about-app"><summary>About Here / there</summary><p>A photo guestbook for a community, event or personal collection. Browse approved moments, search captions and open an original contribution.</p><p>An invited owner uses the studio to upload, review, publish or hide photos and change the title, introduction, theme and layout. Photos stay private until approved. Linkarooie can feature approved contributions; hiding the source revokes both public views on the next request.</p><a href="https://composer.loftwah.com/init">Prepare your own configuration in Init</a></details>' : ""}</main><footer><div><a href="https://composer.loftwah.com/">App Composer</a> · <a href="${base}/owner">Manage this guestbook</a></div>${pagePath === "/owner" ? "" : "<div class=\"public-page-share\" data-page-share hidden><button type=\"button\" class=\"secondary\" data-page-native hidden>Share page</button><button type=\"button\" class=\"secondary\" data-page-copy hidden>Copy page link</button><p role=\"status\" aria-live=\"polite\" data-share-status></p><label data-share-fallback hidden>Published page URL<input readonly aria-label=\"Published page URL\"></label></div>"}Here / there by Loftwah · <a href="https://github.com/loftwah/app-composer-${kind}">Own the source</a></footer><script nonce="${nonce}" src="${base}/brand/navigation.js"></script><script nonce="${nonce}" src="${base}/brand/launcher.js"></script><script type="module" src="${base}/brand/page-performance.mjs"></script><script type="module" src="${base}/brand/page-share.mjs"></script></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Content-Security-Policy": `default-src 'self'; script-src 'self' 'nonce-${nonce}' https://static.cloudflareinsights.com/beacon.min.js; style-src 'self' 'unsafe-inline'; img-src 'self' ${new URL(mediaOrigin).origin}; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      },
    },
  );
}
export function client(base: string, _cookie: string) {
  return `<script type="module" data-owner-client data-base="${escape(base)}" src="${base}/brand/owner.js"></script>`;
}

export function configForm(c: Record<string, any>) {
  return `<form id="config"><fieldset><legend>Make it yours</legend><label>Title<input name="title" maxlength="80" value="${escape(c.title)}" required></label><label>Introduction<textarea name="intro" maxlength="240">${escape(c.intro)}</textarea></label><label>Theme<select name="theme"><option ${c.theme === "daylight" ? "selected" : ""}>daylight</option><option ${c.theme === "midnight" ? "selected" : ""}>midnight</option></select></label><label>Layout<select name="layout"><option ${c.layout === "grid" ? "selected" : ""}>grid</option><option ${c.layout === "editorial" ? "selected" : ""}>editorial</option></select></label><label>Guest contributions<select name="guestAccess"><option value="closed" ${c.guestAccess !== 'postcards' ? 'selected' : ''}>Closed</option><option value="postcards" ${c.guestAccess === 'postcards' ? 'selected' : ''}>Postcards with guest code</option></select></label><p class="small">The public puzzle code is hunter2. Guests can only send new pending postcards: 2 per connection per 15 minutes, 8 per day in total, with a 16-item review queue. Your owner credential stays separate.</p><button>Save configuration</button></fieldset></form>`;
}
export async function commonAPI(
  req: Request,
  env: BaseEnv,
  path: string,
  base: string,
  name: string,
) {
  // This instance can use an existing identity-protected management surface.
  // A redirect grants no app session or API authority; independent installs omit it.
  if ((path === "/owner" || path === "/owner/") && env.OWNER_STUDIO_URL && ["GET", "HEAD"].includes(req.method)) {
    let destination: URL;
    try {
      destination = new URL(env.OWNER_STUDIO_URL);
      if (destination.protocol !== "https:" || destination.username || destination.password || destination.hash || destination.href.length > 2048) throw Error();
      if (destination.origin === new URL(req.url).origin && [path, base + path].includes(destination.pathname)) throw Error();
    } catch {
      return error("The owner management destination needs operator review.", 503);
    }
    return new Response(null, {status:302, headers:{Location:destination.href, "Cache-Control":"no-store", "X-Robots-Tag":"noindex, nofollow"}});
  }
  if (req.method !== "POST") return null;
  if (
    req.headers.get("Origin") !== new URL(req.url).origin &&
    !req.headers.get("Authorization")
  )
    return error("Write origin is not authorised", 403);
  if (path === "/api/login") {
    if (await limited(req, env, "login", 10))
      return error("Too many attempts; try again in 15 minutes", 429);
    const b = await readJSON(req);
    if (!env.OWNER_API_TOKEN || b.token !== env.OWNER_API_TOKEN)
      return error("Owner credential was not accepted", 401);
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Set-Cookie": await sessionCookie(env, name, base),
      },
    });
  }
  if (path === "/api/logout")
    return new Response("{}", {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Set-Cookie":
          name +
          "=; HttpOnly; Secure; SameSite=Strict; Max-Age=0; Path=" +
          (base || "/"),
      },
    });
  if (path === "/api/config") {
    if (!(await authorised(req, env, name)))
      return error("Owner sign-in required", 401);
    const b = await readJSON(req);
    if (b.guestAccess !== undefined && !['closed','postcards'].includes(b.guestAccess))
      return error('Choose closed or moderated guest postcards.');
    const c = {
      ...(b.guestAccess === undefined ? {} : {guestAccess:b.guestAccess}),
      title: text(b.title, 80),
      intro: text(b.intro),
      theme: ["daylight", "midnight"].includes(b.theme) ? b.theme : "daylight",
      layout: ["grid", "editorial"].includes(b.layout) ? b.layout : "grid",
    };
    // Preserve writes from other owner tabs. Older clients submit full settings.
    if (b.changedFields !== undefined) {
      if (!Array.isArray(b.changedFields) ||
          !b.changedFields.every((key: unknown) => typeof key === "string" && Object.hasOwn(c, key)))
        return error("Check the changed settings.");
      for (const key of Object.keys(c))
        if (!b.changedFields.includes(key)) delete (c as Record<string, unknown>)[key];
    }
    await env.DB.prepare(
      "INSERT INTO settings(id,value) VALUES('config',?) ON CONFLICT(id) DO UPDATE SET value=json_patch(settings.value,excluded.value)",
    )
      .bind(JSON.stringify(c))
      .run();
    return json({ ok: true, config: c });
  }
  return null;
}
export function login() {
  return `<h1>Owner studio</h1><p>This is the private owner entrance. Guest codes do not work here. The private owner credential grants moderation and configuration access; it is never included in a portable spec.</p><form id="login"><label>Owner credential<input name="token" type="password" autocomplete="current-password" required></label><button>Sign in securely</button></form><p role="status" class="message" aria-live="polite"></p>`;
}
