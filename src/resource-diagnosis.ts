import { error, json } from "./common.ts";
import {
  lineageEligibleSQL,
  resourceRestoreEligibleSQL,
} from "./resource-lineage.ts";
import { pendingLimit, itemLimit } from "./resource-public.ts";
import type {
  ResourceEnv,
  ResourceRow,
  ResourceIdentity,
} from "./resources.ts";

// One consistent read. Include withdrawn-source checks just as the invitation
// does. No item text, URLs, object keys or invitation codes enter the report.
export async function invitationDiagnosis(
  env: ResourceEnv,
  resource: ResourceRow,
  proof: ResourceIdentity,
) {
  const unavailable = () =>
    error(
      "Invitation status is unavailable. Reopen the selected Guestbook and try again.",
      503,
    );
  try {
    const result = await env.DB.prepare(
      `
      WITH entries AS (
        SELECT id, resource_id, status FROM guestbook_resource_items
        WHERE resource_id=? AND status!='deleted' LIMIT ?
      )
      SELECT r.active_revision AS configuration, r.paused, r.visible,
        json_extract(c.config_json,'$.guestAccess') AS access,
        c.activated_at IS NOT NULL AND ${resourceRestoreEligibleSQL("r")}
        AND NOT EXISTS(SELECT 1 FROM entries e WHERE NOT (${lineageEligibleSQL("e")})) AS eligible,
        (SELECT COUNT(*) FROM entries WHERE status='pending') AS pending,
        (SELECT COUNT(*) FROM entries) AS stored
      FROM guestbook_resources r LEFT JOIN guestbook_resource_configs c
        ON r.id=c.resource_id AND c.revision=r.active_revision
      WHERE r.id=? AND r.workspace_id=? AND r.account_id=? AND r.environment=? AND r.target=? AND r.version=?
    `,
    )
      .bind(
        resource.id,
        itemLimit + 1,
        resource.id,
        proof.workspace,
        proof.account,
        proof.environment,
        proof.target,
        resource.version,
      )
      .first<{
        configuration: number | null;
        paused: number;
        visible: number;
        access: string | null;
        eligible: number;
        pending: number;
        stored: number;
      }>();
    if (
      !result ||
      result.stored > itemLimit ||
      (result.configuration !== null &&
        !["postcards", "members", "closed"].includes(result.access ?? ""))
    )
      return unavailable();
    const invitation =
      !result.visible || !result.configuration
        ? "private"
        : !result.eligible
          ? "unavailable"
          : result.paused
            ? "paused"
            : result.access !== "postcards"
              ? "closed"
              : result.pending >= pendingLimit || result.stored >= itemLimit
                ? "full"
                : "open";
    const report = {
      contract: 1,
      operation: "invitation-capacity",
      capture: crypto.randomUUID(),
      observedAt: new Date().toISOString(),
      scope: { ...proof, resource: resource.id },
      resourceVersion: resource.version,
      configuration: result.configuration,
      invitation,
      pending: result.pending,
      stored: result.stored,
      limits: { pending: pendingLimit, stored: itemLimit },
      media:
        typeof env.MEDIA?.get === "function"
          ? "binding-present"
          : "disconnected",
    };
    if (new TextEncoder().encode(JSON.stringify(report)).length > 2048)
      return unavailable();
    const response = json(report);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return unavailable();
  }
}
