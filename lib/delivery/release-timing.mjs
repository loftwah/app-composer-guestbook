// MIT. One small, portable release clock for the routine changed-code -> verified
// production path. It does not orchestrate a release and it never changes a
// release result: a successful-but-slow release is still deployed, but its timing
// SLO is recorded as over-budget and a deduplicated GitHub issue is filed.
//
// Canonical contract: loftwah/app-composer#624. The same module is vendored into
// independently released repositories so each keeps its own release authority.

import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/**
 * @typedef {{name: string, durationMs: number}} Stage
 * @typedef {{repo: string, releasePath: string}} Route
 * @typedef {{title: string, body: string}} Payload
 * @typedef {{number: number, body?: string}} Issue
 * @typedef {Pick<Console,"log" | "error">} Logger
 * @typedef {{
 *   findOpen(key: string, known?: number): Promise<Issue | null>,
 *   create?(payload: Payload): Promise<Issue>,
 *   comment(number: number, body: string): Promise<Issue>
 * }} Reporter
 * @typedef {Route & {issue: number, recoveredBy?: string}} Breach
 * @typedef {Record<string, unknown> & {firstEditToGuardStartMs?: number, liveRevision?: string}} Notes
 * @typedef {Route & {
 *   schema: string, project: string, sha: string, runId: string, status: string,
 *   totalMs: number, limitMs: number, targetMs: number, stages: Stage[],
 *   startedAt: string, liveRevision?: string, notes: Notes,
 *   alert: {state: string, issue: number | null, fingerprint: string | null}
 * }} Receipt
 * @typedef {{
 *   repo: string, sha: string, project?: string, runId?: string, kind?: string,
 *   releasePath?: string, receiptDir?: string, targetMs?: number, limitMs?: number,
 *   now?: () => number, wallClock?: () => Date, firstEditAt?: string | null,
 *   github?: Reporter | null, logger?: Logger, threshold?: boolean
 * }} ReleaseOptions
 * @typedef {{status?: string, liveRevision?: string | null, target?: string | null, reason?: string | null}} FinishOptions
 */

export const RECEIPT_SCHEMA = "release-timing/v1";
export const TARGET_MS = 180_000;
export const LIMIT_MS = 300_000;
export const COMPOSER_LIMIT_MS = 120_000;
export const ALERT_LABEL = "delivery-sla";
export const MARKER_PREFIX = "delivery-sla:";
const FIRST_EDIT_BOTTLENECK = "first-edit to exact live identity";

// Full UTC ISO 8601: `Z` only, whole seconds or exactly three fractional digits.
// `date -u +%Y-%m-%dT%H:%M:%SZ` emits the seconds-only form.
const FULL_UTC_SECOND = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{3}))?Z$/;

/** @param {unknown} error */
function commandFailure(error) {
  if (error && typeof error === "object") {
    if ("stderr" in error && error.stderr != null) return error.stderr;
    if ("message" in error) return error.message;
  }
}

const SECRET_KEY = /(token|secret|password|passwd|cookie|authorization|api[-_]?key|private[-_]?key)/i;
/** @type {[RegExp,string][]} */
const SECRET_VALUE = [
  [/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, "[redacted]"],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1[redacted]"],
  [/\b(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1[redacted]@"],
  [/([?&](?:token|secret|signature|sig|key|password)=)[^&\s]+/gi, "$1[redacted]"],
];

/** True when the duration is below the selected release limit. */
/** @param {number} durationMs */
export function isWithinLimit(durationMs, limitMs = LIMIT_MS) {
  return Number.isFinite(durationMs) && durationMs < limitMs;
}

/** Classify a completed routine release against its configured budget. */
/** @param {number} durationMs */
export function classifyDuration(durationMs, { failed = false, limitMs = LIMIT_MS } = {}) {
  if (failed) return "failed";
  if (!Number.isFinite(durationMs) || durationMs < 0) return "measurement-unavailable";
  return isWithinLimit(durationMs, limitMs) ? "passed" : "over-budget";
}

/** @param {unknown} value */
function parseFirstEditAt(value) {
  if (typeof value !== "string") return null;
  const match = FULL_UTC_SECOND.exec(value);
  if (!match || match[0] !== value) return null;
  const epoch = Date.parse(value);
  if (!Number.isFinite(epoch)) return null;
  // Round-trip through toISOString to reject rollover (e.g. 2026-02-30, 24:00:00)
  // and to pin the stored note to the canonical three-digit UTC form.
  const normalized = match[2] ? `${match[1]}.${match[2]}Z` : `${match[1]}.000Z`;
  return new Date(epoch).toISOString() === normalized ? epoch : null;
}

/** Remove credentials, private URLs and obvious secret-shaped values. */
/** @param {unknown} value @returns {unknown} */
export function redact(value, depth = 0) {
  if (depth > 8) return "[depth-limit]";
  if (value === null || value === undefined) return value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    let text = value;
    for (const [pattern, replacement] of SECRET_VALUE) text = text.replace(pattern, replacement);
    return text.length > 2_000 ? text.slice(0, 2_000) + "…" : text;
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1));
  if (typeof value === "object") {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (SECRET_KEY.test(key)) out[key] = "[redacted]";
      else out[key] = redact(item, depth + 1);
    }
    return out;
  }
  return String(value);
}

/** @param {Route & {bottleneck: string}} options */
export function stableFingerprint({ repo, releasePath, bottleneck }) {
  return createHash("sha256")
    .update(`${repo}\n${releasePath}\n${bottleneck}`)
    .digest("hex")
    .slice(0, 16);
}

/** @param {Date | string | number} value */
function iso(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date(0).toISOString();
}

/** @param {number} value */
function round(value) {
  return Math.max(0, Math.round(value));
}

/** @param {string} path @param {unknown} value */
function writeJson(path, value) {
  mkdirSync(join(path, ".."), { recursive: true });
  const temporary = path + ".tmp";
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", {mode:0o600});
  renameSync(temporary, path);
}

/** @param {string} path */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Validate a receipt before another tool trusts it. */
/** @param {Receipt} receipt */
export function assertReceipt(receipt) {
  if (!receipt || receipt.schema !== RECEIPT_SCHEMA) throw new Error("release receipt schema mismatch");
  if (!/^[0-9a-f]{40}$/.test(receipt.sha ?? "")) throw new Error("release receipt source SHA is invalid");
  if (typeof receipt.runId !== "string" || receipt.runId.length < 8) throw new Error("release receipt run id is invalid");
  if (!Array.isArray(receipt.stages)) throw new Error("release receipt stages are invalid");
  if (!Number.isFinite(receipt.totalMs) || receipt.totalMs < 0) throw new Error("release receipt total is invalid");
  const summed = receipt.stages.reduce((total, stage) => total + (Number(stage.durationMs) || 0), 0);
  if (summed > receipt.totalMs + Math.max(5, receipt.stages.length * 2))
    throw new Error("release receipt stage times exceed the total");
  if (receipt.liveRevision && receipt.liveRevision !== receipt.sha)
    throw new Error("release receipt live revision does not match the source SHA");
  return receipt;
}

/** GitHub CLI adapter. Issues-write only; no token ever enters a receipt. */
/** @param {{repo:string, exec?: typeof execFileSync, timeout?: number, logger?: Logger}} options */
export function createGitHubAdapter({ repo, exec = execFileSync, timeout = 20_000, logger: _logger = console }) {
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo ?? "")) throw new Error("GitHub adapter needs an owner/name repository");
  /** @param {string[]} args @param {{input?:string}} [options] */
  const gh = (args, options = {}) =>
    exec("gh", ["--repo", repo, ...args], {
      encoding: "utf8",
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      stdio: options.input ? ["pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
      input: options.input,
    });
  return {
    /** @param {string} fingerprint @param {number} [recordedIssue] */
    async findOpen(fingerprint, recordedIssue) {
      const marker = `<!-- ${MARKER_PREFIX}${fingerprint} -->`;
      // GitHub's issue list can lag behind a successful create. Check the
      // private receipt's exact issue first, including its marker and state.
      if (typeof recordedIssue === "number" && Number.isSafeInteger(recordedIssue) && recordedIssue > 0) {
        const known = JSON.parse(gh(["issue", "view", String(recordedIssue), "--json", "number,state,body"]));
        if (known.state === "OPEN" && known.number === recordedIssue && known.body?.includes(marker)) return known;
      }
      const raw = gh([
        "issue",
        "list",
        "--state",
        "open",
        "--label",
        ALERT_LABEL,
        "--limit",
        "200",
        "--json",
        "number,title,body",
      ]);
      /** @type {Issue[]} */
      const issues = JSON.parse(raw || "[]");
      return issues.find((issue) => String(issue.body ?? "").includes(`<!-- ${MARKER_PREFIX}${fingerprint} -->`)) ?? null;
    },
    /** @param {Payload} payload */
    async create({ title, body }) {
      let raw;
      try {
        raw = gh(["issue", "create", "--title", title, "--body-file", "-", "--label", ALERT_LABEL], {
          input: body,
        });
      } catch (error) {
        if (!/label|not found/i.test(String(commandFailure(error) ?? ""))) throw error;
        try {
          gh([
            "label",
            "create",
            ALERT_LABEL,
            "--description",
            "Routine release exceeded its delivery time limit",
            "--color",
            "D93F0B",
          ]);
        } catch (labelError) {
          if (!/already exists/i.test(String(commandFailure(labelError) ?? ""))) throw labelError;
        }
        raw = gh(["issue", "create", "--title", title, "--body-file", "-", "--label", ALERT_LABEL], {
          input: body,
        });
      }
      const match = String(raw).match(/\/issues\/(\d+)/);
      if (!match) throw new Error("GitHub issue creation returned no issue number");
      return { number: Number(match[1]), url: String(raw).trim() };
    },
    /** @param {number} number @param {string} body */
    async comment(number, body) {
      gh(["issue", "comment", String(number), "--body-file", "-"], { input: body });
      return { number };
    },
  };
}

/** @param {Receipt} receipt @param {number | null} firstEditMs */
function firstEditTimingRows(receipt, firstEditMs) {
  if (firstEditMs === null) return "";
  const leadIn = receipt.notes?.firstEditToGuardStartMs;
  const leadInRow = typeof leadIn === "number" && Number.isSafeInteger(leadIn) && leadIn >= 0
    ? `| First edit → guard start | ${leadIn} ms |\n`
    : "";
  return `| First edit → live | ${firstEditMs} ms |\n${leadInRow}`;
}

/** @param {{receipt: Receipt, fingerprint: string, bottleneck: string, now: Date, firstEditMs?: number | null}} options */
function issueBody({ receipt, fingerprint, bottleneck, now, firstEditMs = null }) {
  const slowest = receipt.stages
    .slice()
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 5)
    .map((stage) => `| ${stage.name.replaceAll("|", "/")} | ${(stage.durationMs / 1000).toFixed(1)}s |`)
    .join("\n");
  const timing = firstEditMs === null
    ? `Routine release exceeded the ${receipt.limitMs / 1000}s delivery limit`
    : `First edit → exact live identity reached the ${receipt.limitMs / 1000}s delivery limit`;
  const focus = firstEditMs === null
    ? "Remove repeated full gates, duplicate builds, serial waits or avoidable propagation retries only where the same risk stays covered."
    : "Inspect the time between the first relevant edit and the start of the guard.";
  return `<!-- ${MARKER_PREFIX}${fingerprint} -->
## ${timing}

The release crossed its time limit. Let an active upload or migration finish safely.

| Field | Value |
|---|---|
| Repository | \`${receipt.repo}\` |
| Project | \`${receipt.project}\` |
| Release path | \`${receipt.releasePath}\` |
| Source | \`${receipt.sha}\` |
| Run | \`${receipt.runId}\` |
| Status | **${receipt.status}** |
| Guard total | ${(receipt.totalMs / 1000).toFixed(1)}s (limit ${receipt.limitMs / 1000}s, target ${receipt.targetMs / 1000}s) |
${firstEditTimingRows(receipt, firstEditMs)}| Timing category | ${bottleneck} |
| Observed | ${iso(now)} |

### Slowest stages

| Stage | Duration |
|---|---:|
${slowest}

### What to inspect

1. Read the private redacted receipt for this run in \`.release/timing/\`.
2. ${focus}
3. Do not weaken security, data-integrity, identity, payment or hardware checks,
   and do not add a second mandatory CI service.
4. Add a recovery receipt here after a measured compliant release. This issue is
   not auto-closed.

_Receipts contain no credentials, signed URLs or private media._
`;
}

/** @param {{receipt: Receipt, now: Date, firstEditMs?: number | null}} options */
function recoveryBody({ receipt, now, firstEditMs = null }) {
  return `## Measured recovery

A later routine release completed within the limit.

| Field | Value |
|---|---|
| Repository | \`${receipt.repo}\` |
| Source | \`${receipt.sha}\` |
| Run | \`${receipt.runId}\` |
| Guard total | ${(receipt.totalMs / 1000).toFixed(1)}s |
${firstEditTimingRows(receipt, firstEditMs)}| Status | **${receipt.status}** |
| Observed | ${iso(now)} |

This is recovery evidence only. Keep this issue open until the owner or the owning
delivery record explicitly decides it can close.
`;
}

/** Record the latest breach and clear the recovery marker from the previous one. */
/** @param {string} breachesPath @param {Route & {fingerprint:string,issue:number,at?:Date}} details */
function rememberIssue(breachesPath, { fingerprint, repo, releasePath, issue, at = new Date() }) {
  const state = readJson(breachesPath) ?? { schema: "release-timing-breaches/v1", issues: {} };
  state.schema = "release-timing-breaches/v1";
  state.issues = { ...(state.issues ?? {}) };
  const previous = { ...(state.issues[fingerprint] ?? {}) };
  delete previous.recoveredBy;
  delete previous.recoveredAt;
  state.issues[fingerprint] = { ...previous, repo, releasePath, issue, lastBreachAt: iso(at) };
  writeJson(breachesPath, state);
}

/** @param {Reporter} reporter @param {Payload} payload */
function createAlert(reporter, payload) {
  if (!reporter.create) throw new Error("This reporter needs an existing timing issue.");
  return reporter.create(payload);
}

/** Retry redacted alert events queued when GitHub was unavailable. */
/** @param {{pendingDir?:string,github?:Reporter|null,breachesPath?:string}} [options] */
export async function flushPendingAlerts({
  pendingDir = ".release/timing/pending",
  github,
  breachesPath = join(pendingDir, "..", "breaches.json"),
} = {}) {
  const queued = existsSync(pendingDir)
    ? readdirSync(pendingDir).filter((file) => file.endsWith(".json"))
    : [];
  // A missing reporter must never read as "nothing pending": the queued event is
  // the only record of an unfiled breach. Report it so the caller fails visibly.
  if (!github)
    return {
      flushed: 0,
      remaining: queued.length,
      blocked: queued.length ? "github-adapter-unavailable" : null,
    };
  let flushed = 0;
  let remaining = 0;
  for (const name of queued) {
    const path = join(pendingDir, name);
    const pending = readJson(path);
    if (!pending?.payload?.title || !pending?.payload?.body) {
      remaining += 1;
      continue;
    }
    try {
      const existing = await github.findOpen(pending.fingerprint, readJson(breachesPath)?.issues?.[pending.fingerprint]?.issue);
      const issue = existing
        ? await github.comment(existing.number, pending.payload.body)
        : await createAlert(github, pending.payload);
      // An alert that arrived through the queue is still a known breach: record
      // its issue so a later compliant release can attach recovery evidence.
      if (pending.repo && pending.releasePath && Number.isInteger(issue?.number)) {
        try {
          rememberIssue(breachesPath, {
            fingerprint: pending.fingerprint,
            repo: pending.repo,
            releasePath: pending.releasePath,
            issue: issue.number,
          });
        } catch {
          // Recovery bookkeeping must not re-queue an alert that was filed.
        }
      }
      rmSync(path, { force: true });
      flushed += 1;
    } catch {
      remaining += 1;
    }
  }
  return { flushed, remaining };
}

/**
 * One run. Call `stage()` around every measured qualification/upload/live check.
 * The same clock starts before the first required final qualification and stops
 * only after exact live identity is verified.
 */
/** @param {ReleaseOptions} options */
export function createReleaseRun({
  repo,
  project = repo,
  sha,
  runId = randomUUID(),
  kind = "worker-production",
  releasePath = "scripts/deploy.mjs",
  receiptDir = ".release/timing",
  targetMs = TARGET_MS,
  limitMs = LIMIT_MS,
  now = () => performance.now(),
  wallClock = () => new Date(),
  firstEditAt = null,
  github = null,
  logger = console,
  threshold = true,
} = { repo: "", sha: "" }) {
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo ?? "")) throw new Error("release run needs an owner/name repository");
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("release run needs the exact 40-character source SHA");
  const dir = receiptDir;
  const pendingDir = join(dir, "pending");
  const breachesPath = join(dir, "breaches.json");
  mkdirSync(dir, { recursive: true });

  const startedMono = now();
  const startedAt = iso(wallClock());
  const startedWallMs = Date.parse(startedAt);
  const firstEditMs = parseFirstEditAt(firstEditAt);
  /** @type {Stage[]} */
  const stages = [];
  let finished = false;
  /** @type {Receipt | null} */
  let receipt = null;
  /** @type {Promise<string | undefined> | null} */
  let alertPromise = null;
  let alertState = "none";
  /** @type {number | null} */
  let alertIssue = null;
  /** @type {string | null} */
  let alertFingerprint = null;
  let failed = false;
  /** @type {unknown} */
  let failure = null;
  /** @type {Notes} */
  let notes = {};

  const total = () => Math.max(0, now() - startedMono);

  const bottleneckStage = () => {
    if (!stages.length) return "qualification before the first measured stage";
    const slowest = stages.reduce((a, b) => (b.durationMs > a.durationMs ? b : a));
    return slowest.name;
  };

  /** @param {string} fingerprint @param {number} issue */
  const rememberBreach = (fingerprint, issue) => {
    rememberIssue(breachesPath, { fingerprint, repo, releasePath, issue, at: wallClock() });
  };

  /** @returns {[string,Breach][]} */
  const knownBreaches = () => {
    /** @type {{issues:Record<string,Breach>}} */
    const state = readJson(breachesPath) ?? { issues: {} };
    return Object.entries(state.issues ?? {}).filter(([, value]) => value?.repo === repo && value?.releasePath === releasePath);
  };

  /** @param {string} fingerprint */
  const pendingPath = (fingerprint) => join(pendingDir, `${fingerprint}.json`);
  const firstEditFingerprint = stableFingerprint({ repo, releasePath, bottleneck: FIRST_EDIT_BOTTLENECK });

  /** @param {string} fingerprint @param {Payload} payload @param {unknown} reason */
  const queuePending = (fingerprint, payload, reason) => {
    writeJson(pendingPath(fingerprint), {
      schema: "release-timing-pending/v1",
      fingerprint,
      repo,
      releasePath,
      reason: redact(reason),
      queuedAt: iso(wallClock()),
      payload: redact(payload),
    });
  };

  /** @param {string} reason @param {{bottleneck?: string,completedReceipt?: Receipt | null,firstEditMs?:number|null}} [options] */
  const raiseAlert = async (reason, {
    bottleneck = bottleneckStage(), completedReceipt = null, firstEditMs = null,
  } = {}) => {
    const fingerprint = stableFingerprint({ repo, releasePath, bottleneck });
    alertFingerprint = fingerprint;
    const payload = {
      title: firstEditMs === null
        ? alertTitle(bottleneck)
        : `[DELIVERY SLA] ${repo} · First edit → exact live identity reached the ${limitMs / 1000}s limit`,
      body: issueBody({
        receipt: completedReceipt ?? snapshot("over-budget"), fingerprint, bottleneck,
        now: wallClock(), firstEditMs,
      }),
    };
    if (!github) {
      alertState = "pending";
      queuePending(fingerprint, payload, "GitHub issue reporting is not configured");
      return;
    }
    try {
      const existing = await github.findOpen(fingerprint, readJson(breachesPath)?.issues?.[fingerprint]?.issue);
      if (existing) {
        await github.comment(existing.number, `<!-- ${MARKER_PREFIX}${fingerprint} -->\n` + payload.body);
        alertState = "updated";
        alertIssue = existing.number;
        try {
          rememberBreach(fingerprint, existing.number);
        } catch {
          // The breach comment was already posted. Keep its delivery result.
          logger.error(`Could not record local recovery state for issue #${alertIssue}.`);
        }
      } else {
        const created = await createAlert(github, payload);
        alertState = "created";
        alertIssue = created.number;
        rememberBreach(fingerprint, created.number);
      }
      rmSync(pendingPath(fingerprint), { force: true });
      logger.log(`Delivery SLA ${alertState}: issue #${alertIssue} (${bottleneck})`);
    } catch (error) {
      alertState = "pending";
      queuePending(fingerprint, payload, commandFailure(error) ?? String(error));
      logger.error(`Delivery SLA alert pending (${reason}): GitHub write failed; a redacted event is queued for the next run.`);
    }
    return alertState;
  };

  const alertTitle = (bottleneck = bottleneckStage()) =>
    `[DELIVERY SLA] ${repo} · Routine release exceeded ${limitMs / 1000}s — ${bottleneck}`;

  const snapshot = (status = "running") => {
    const measured = stages.reduce((value, stage) => value + (Number(stage.durationMs) || 0), 0);
    return {
      schema: RECEIPT_SCHEMA,
      version: 1,
      repo,
      project,
      sha,
      runId,
      kind,
      releasePath,
      targetMs,
      limitMs,
      startedAt,
      endedAt: status === "running" ? null : iso(wallClock()),
      totalMs: round(total()),
      unmeasuredMs: round(Math.max(0, total() - measured)),
      stages: stages.map((stage) => ({ name: stage.name, durationMs: round(stage.durationMs) })),
      status,
      failure: failure ? redact(failure) : null,
      notes: /** @type {Notes} */ (redact(notes)),
      alert: { state: alertState, issue: alertIssue, fingerprint: alertFingerprint },
      coverage: notes.coverage ?? "measured from before the first required final qualification to exact live identity",
    };
  };

  // A running receipt is the stuck-run watchdog's only honest signal. It is
  // replaced atomically at finish; a stale one is never a green pass.
  writeJson(join(dir, `receipt-${runId}.json`), snapshot("running"));

  const maybeThreshold = async () => {
    if (!threshold || alertPromise || alertState !== "none") return;
    if (total() < limitMs) return;
    logger.error(`Delivery SLA exceeded ${(limitMs / 1000).toFixed(0)}s at ${(total() / 1000).toFixed(1)}s; reporting now.`);
    alertPromise = raiseAlert("threshold");
    await alertPromise;
    writeJson(join(dir, `receipt-${runId}.json`), snapshot("running"));
  };

  return {
    get receipt() {
      return receipt;
    },
    get alertState() {
      return alertState;
    },
    get alertIssue() {
      return alertIssue;
    },
    async flushPending() {
      return flushPendingAlerts({ pendingDir, github });
    },
    // Keep the event loop free during slow subprocesses. An in-flight stage
    // owns the same fingerprint and receipt as the completed release.
    /** @template T @param {string} name @param {() => T} work */
    async stage(name, work) {
      const started = now();
      const stage = { name: String(name), durationMs: 0 };
      stages.push(stage);
      const alarm = threshold ? setInterval(() => {
        if (total() < limitMs || alertPromise) return;
        stage.durationMs = Math.max(0, now() - started);
        void maybeThreshold().catch(() => logger.error("Delivery SLA alert pending. Check the release watchdog."));
      }, 1000) : null;
      alarm?.unref();
      try {
        return await work();
      } finally {
        if (alarm) clearInterval(alarm);
        stage.durationMs = Math.max(0, now() - started);
        await maybeThreshold();
        if (alertPromise) await alertPromise;
      }
    },
    /** @param {string} name @param {number} durationMs */
    recordStage(name, durationMs) {
      stages.push({ name: String(name), durationMs: Math.max(0, Number(durationMs) || 0) });
    },
    /** @param {string} key @param {unknown} value */
    note(key, value) {
      notes[String(key)] = value;
    },
    /** @param {FinishOptions} [options] */
    async finish({ status = "passed", liveRevision = null, target = null, reason = null } = {}) {
      if (finished) return receipt;
      finished = true;
      const elapsed = total();
      if (reason) notes.finishReason = reason;
      if (target) notes.deployTarget = target;
      if (liveRevision) notes.liveRevision = liveRevision;
      if (liveRevision && liveRevision !== sha) {
        failed = true;
        failure = failure ?? "live revision does not match the released source";
      }
      if (status === "failed") {
        failed = true;
        failure = failure ?? "release finished with an explicit failed status";
      }
      const finalStatus = failed ? "failed" : status === "incomplete" || !liveRevision ? "incomplete" : classifyDuration(elapsed, { limitMs });
      notes.coverage = notes.coverage ?? "measured from before the first required final qualification to exact live identity";
      let firstEditToLiveMs = null;
      if (firstEditMs !== null && firstEditMs <= startedWallMs && liveRevision === sha &&
          !failed && finalStatus !== "incomplete") {
        // Exact, non-negative pre-guard interval from the validated first edit to
        // the snapped guard start. Emit it directly so readers need not estimate
        // it by subtracting the rounded guard total from first-edit-to-live.
        const guardLeadInMs = startedWallMs - firstEditMs;
        firstEditToLiveMs = round(guardLeadInMs + elapsed);
        notes.firstEditAt = new Date(firstEditMs).toISOString();
        notes.firstEditToGuardStartMs = guardLeadInMs;
        notes.firstEditToLiveIdentityMs = firstEditToLiveMs;
      }
      notes.firstEditStatus = firstEditToLiveMs === null
        ? "measurement-unavailable"
        : classifyDuration(firstEditToLiveMs, { limitMs });
      receipt = snapshot(finalStatus);
      writeJson(join(dir, `receipt-${runId}.json`), assertReceipt(receipt));

      if (finalStatus === "over-budget") {
        if (!alertPromise) alertPromise = raiseAlert("completed over budget");
        await alertPromise;
      } else if (finalStatus === "passed") {
        if (firstEditToLiveMs !== null && firstEditToLiveMs >= limitMs &&
            !alertPromise && alertState === "none") {
          await raiseAlert("first-edit to live reached the limit", {
            bottleneck: FIRST_EDIT_BOTTLENECK,
            completedReceipt: receipt,
            firstEditMs: firstEditToLiveMs,
          });
        }
        // Recovery evidence is attached once to each known open issue, never auto-closed.
        const state = readJson(breachesPath) ?? { issues: {} };
        let changed = false;
        for (const [fingerprint, known] of knownBreaches()) {
          if (!github || known.recoveredBy) continue;
          const firstEditBreach = fingerprint === firstEditFingerprint;
          if (firstEditBreach && (firstEditToLiveMs === null || firstEditToLiveMs >= limitMs)) continue;
          try {
            await github.comment(
              known.issue,
              `<!-- ${MARKER_PREFIX}recovery:${runId} -->\n` + recoveryBody({ receipt, now: wallClock(), firstEditMs: firstEditBreach ? firstEditToLiveMs : null }),
            );
            state.issues[fingerprint] = { ...known, recoveredBy: runId, recoveredAt: iso(wallClock()) };
            changed = true;
          } catch {
            // A failed recovery comment must not turn a verified release green or red.
          }
        }
        if (changed) writeJson(breachesPath, state);
      }
      receipt.alert.state = alertState;
      receipt.alert.issue = alertIssue;
      receipt.alert.fingerprint = alertFingerprint;
      writeJson(join(dir, `receipt-${runId}.json`), receipt);
      return receipt;
    },
    /** @param {{ message?: string }} error @param {FinishOptions} [options] */
    async fail(error, { reason = "release failed before verified live identity", liveRevision = null, target = null } = {}) {
      if (finished) return receipt;
      failed = true;
      failure = redact(error?.message ?? String(error));
      return this.finish({ status: "failed", liveRevision, target, reason });
    },
  };
}

/** Find receipts that started but never finished (an externally scheduled check). */
/** @param {{receiptDir?:string,now?:Date,limitMs?:number}} [options] */
export function findStuckRuns({ receiptDir = ".release/timing", now = new Date(), limitMs } = {}) {
  if (!existsSync(receiptDir)) return [];
  const stuck = [];
  for (const name of readdirSync(receiptDir).filter((file) => /^receipt-.*\.json$/.test(file))) {
    const receipt = readJson(join(receiptDir, name));
    if (!receipt || receipt.status !== "running" || !receipt.startedAt) continue;
    const ageMs = now.getTime() - new Date(receipt.startedAt).getTime();
    if (Number.isFinite(ageMs) && ageMs >= (limitMs ?? receipt.limitMs ?? LIMIT_MS)) stuck.push({ ...receipt, ageMs });
  }
  return stuck;
}

/** Report one stuck run through the same deduplicated alert path. */
/** @param {{stuck:Receipt & {ageMs:number},github?:Reporter|null,logger?:Logger,pendingDir?:string}} options */
export async function reportStuckRun({ stuck, github, logger = console, pendingDir }) {
  if (stuck.alert?.state && stuck.alert.state !== "none") return stuck.alert.state;
  const fingerprint = stableFingerprint({
    repo: stuck.repo,
    releasePath: stuck.releasePath,
    bottleneck: "run did not finish",
  });
  const payload = {
    title: `[DELIVERY SLA] ${stuck.repo} · Release run did not finish — ${stuck.releasePath}`,
    body: `<!-- ${MARKER_PREFIX}${fingerprint} -->
## Release run did not finish within ${(stuck.limitMs ?? LIMIT_MS) / 1000}s

| Field | Value |
|---|---|
| Repository | \`${stuck.repo}\` |
| Release path | \`${stuck.releasePath}\` |
| Source | \`${stuck.sha}\` |
| Run | \`${stuck.runId}\` |
| Started | ${stuck.startedAt} |
| Observed age | ${(stuck.ageMs / 1000).toFixed(1)}s |

The run never recorded verified live identity. Inspect the host process, then
record a fresh measured release. Do not treat a stale receipt as a pass.
`,
  };
  try {
    if(!github)throw new Error("GitHub adapter unavailable");
    const existing = await github.findOpen(fingerprint);
    if (existing) await github.comment(existing.number, payload.body);
    else await createAlert(github, payload);
    return existing ? "updated" : "created";
  } catch (error) {
    if(pendingDir)writeJson(join(pendingDir,`${fingerprint}.json`),{schema:"release-timing-pending/v1",fingerprint,repo:stuck.repo,releasePath:stuck.releasePath,payload:redact(payload),queuedAt:iso(new Date())});
    logger.error("Delivery SLA stuck alert pending. Retry with the release watchdog.");
    return "pending";
  }
}

// A release can only append to its existing timing issue. Keep the release
// login out of reporting and the Issues credential out of build subprocesses.
/** @param {{repo:string,token?:string,exec?:typeof execFileSync}} options */
export function timingReporter({ repo, token, exec = execFileSync }) {
  if (repo !== "loftwah/app-composer-guestbook" || !token?.trim()) return null;
  const number = 43;
  const endpoint = `repos/${repo}/issues/${number}/comments`;
  /** @param {string[]} args @param {string} [input] */
  const gh = (args, input) => exec("gh", args, {
    encoding: "utf8",
    timeout: 20_000,
    input,
    env: { PATH: process.env.PATH, GH_TOKEN: token, GH_PROMPT_DISABLED: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  return {
    async findOpen() {
      return { number };
    },
    /** @param {number} target @param {string} body */
    async comment(target, body) {
      if (target !== number) throw new Error("Unexpected timing issue");
      const run = body.match(/^\| Run \| `([a-zA-Z0-9-]+)` \|$/m)?.[1];
      if (!run || !body.includes("| Repository | `" + repo + "` |"))
        throw new Error("Missing release identity");
      const kind = body.includes("<!-- delivery-sla:recovery:") ? "recovery" : "breach";
      const marker = `<!-- timing-event:${kind}:${run} -->`;
      // The previous write may have succeeded despite a lost response.
      const seen = gh(["api", endpoint, "--paginate", "--jq",
        `.[] | select(.body | startswith("${marker}")) | .id`]);
      if (!seen.trim()) {
        gh(["--repo", repo, "issue", "comment", String(number), "--body-file", "-"],
          marker + "\n" + body);
      }
      return { number };
    },
  };
}
