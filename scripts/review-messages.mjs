// Owner-only local review. No credentials, aliases, media, IPs or content in the default report.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const cwd = fileURLToPath(new URL("../", import.meta.url));
const config = JSON.parse(readFileSync(cwd + "wrangler.jsonc", "utf8"));
const target = config.vars.OPEN_MESSAGE_INVITATION;
if (config.name !== "composer-guestbook" || config.vars.RESOURCE_ENVIRONMENT !== "production" ||
    !/^[a-z0-9-]{6,64}:[1-9][0-9]*$/.test(target ?? "")) throw Error("Check the production invitation.");
const [resource, revision] = target.split(":");
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--pending")) throw Error("Only --pending is supported.");
const pending = args.length === 1;
const sql = `SELECT i.created_at AS received, i.status, i.id LIKE 'note-%' AS open_message
    ${pending ? ", substr(i.caption,1,160) AS untrusted_message" : ""}
  FROM guestbook_resource_items i JOIN guestbook_resources r ON r.id=i.resource_id
  WHERE r.id='${resource}' AND r.active_revision=${revision} AND i.synthetic=0 AND
  ${pending ? "i.status='pending'" : "i.status!='deleted' AND (i.status='pending' OR i.created_at >= datetime('now','-3 days'))"}
  ORDER BY i.created_at DESC LIMIT ${pending ? 16 : 200}`;
const result = JSON.parse(execFileSync("pnpm", ["wrangler","d1","execute","DB","--remote","--config","wrangler.jsonc","--env=","--command",sql,"--json"],{cwd,encoding:"utf8"}));
if (!result[0]?.success || !Array.isArray(result[0].results)) throw Error("Review query failed.");
console.log(JSON.stringify({resource,revision,entries:result[0].results}));
