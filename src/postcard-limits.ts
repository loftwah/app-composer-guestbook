import { error, escape, html, json, settings, type BaseEnv } from "./common.ts";
import { guestDefaults, postcardCapacity } from "./guest.ts";

const bounded = (value: number, limit: number) =>
  Number.isSafeInteger(value) && value >= 0 && value <= limit;

async function snapshot(env: BaseEnv, base: string, revision: string) {
  const config = await settings(env, guestDefaults);
  const counts = await postcardCapacity(env, config, revision);
  if (
    !counts ||
    !/^[0-9a-f]{40}$/.test(revision) ||
    !bounded(counts.stored, counts.limits.stored) ||
    !bounded(counts.pending, counts.stored) ||
    !bounded(counts.daily, counts.limits.daily)
  )
    return null;

  // Only a fixed set of counts and states leaves the gallery. Do not copy
  // settings, user records or any credential into the report.
  const {
    pending,
    stored,
    daily,
    limits,
    enabled,
    paused,
    observedAt,
    capture,
  } = counts;
  const reasons: string[] = [];
  if (!enabled)
    reasons.push("Guest postcards are closed. Check guest access in settings.");
  if (paused)
    reasons.push(
      "Submissions are paused. Check the pause setting before inviting visitors.",
    );
  if (stored >= limits.stored)
    reasons.push(
      "The collection is full. Hidden and rejected contributions still count towards storage.",
    );
  if (pending >= limits.pending)
    reasons.push(
      "The review queue is full. Review pending contributions before asking visitors to retry.",
    );
  if (daily >= limits.daily)
    reasons.push(
      "The daily limit resets at midnight UTC. A failed upload can use a slot.",
    );
  return {
    app: "guestbook",
    version: 1,
    operation: "postcard-limits",
    resource: "gallery",
    deployment: base ? "mounted" : "standalone",
    revision,
    capture,
    observedAt,
    enabled,
    paused,
    pending,
    stored,
    daily,
    limits,
    reasons,
  };
}

// An authenticated owner can inspect the root gallery without fetching the
// full gallery export. Resource invitations have different limits and grants.
export async function ownerPostcardLimits(
  req: Request,
  env: BaseEnv,
  base: string,
  revision: string,
) {
  const report = await snapshot(env, base, revision).catch(() => null);
  const unavailable =
    "Postcard counts are unavailable. Try again from the studio.";
  if (req.headers.get("Accept") === "application/json") {
    return report ? json(report) : error(unavailable, 503);
  }
  const body = report
    ? `
    <p class="lede">${report.reasons.length ? "Guest postcards are blocked." : "The shared limits have room."}</p>
    ${report.reasons.map((reason) => `<p>${escape(reason)}</p>`).join("")}
    <ul>
      <li>Pending review · ${report.pending} of ${report.limits.pending}</li>
      <li>Stored contributions · ${report.stored} of ${report.limits.stored}</li>
      <li>Daily slots used · ${report.daily} of ${report.limits.daily} since midnight UTC</li>
    </ul>
    <p>This check covers the main gallery. It skips individual visitor limits, invitation-only collections and photo uploads.</p>
    <p class="small">Checked <time datetime="${report.observedAt}">${new Date(report.observedAt).toUTCString()}</time> · ${report.deployment} · ${revision.slice(0, 8)}</p>
    <div class="row">
      <a class="button" href="${base}/owner#review">Review contributions</a>
      <a href="${base}/owner/postcard-limits">Check again</a>
    </div>
    <h2>Private support report</h2>
    <p>The report includes these counts, guest access and pause settings, the app revision, check ID and time. Names, messages and photos stay out.</p>
    <a class="button" download="guestbook-capacity-${report.capture}.json" href="data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(report, null, 2))}">Download support report</a>`
    : `<p>${unavailable}</p>`;
  return html(
    "Postcard limits",
    `<a href="${base}/owner">Back to the studio</a><h1>Postcard limits</h1>${body}`,
    base,
    "guestbook",
    "daylight",
    "Private studio check.",
    env.PUBLIC_ORIGIN,
    "/owner",
    env.PUBLIC_ORIGIN,
    "Here / there",
    report ? 200 : 503,
  );
}
