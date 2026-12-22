import { and, eq, gt, like } from "drizzle-orm";
import { storageDeletions, type Database } from "@avanti/db";
import { enqueueUsageAlerts, logUsageAlerts } from "./commercial-usage";
import type { Services } from "./context";
import { refreshConsistency, scheduleCopilot } from "./copilot";
import type { CaseRow } from "./dossier";
import { enqueueSubmissionReceipt, scheduleNotificationDelivery } from "./notifications";

/** A file on its way holds a lease: moving the case under it would refuse that file. */
export async function uploadRunning(tx: Database, row: CaseRow, now: Date) {
  const [upload] = await tx
    .select({ id: storageDeletions.id })
    .from(storageDeletions)
    .where(
      and(
        eq(storageDeletions.caseId, row.id),
        like(storageDeletions.id, "upload:%"),
        gt(storageDeletions.nextAttemptAt, now.toISOString()),
      ),
    )
    .limit(1);
  return upload !== undefined;
}

export type Received = {
  notificationId?: string;
  quota: Awaited<ReturnType<typeof enqueueUsageAlerts>>;
};
export const nothingReceived: Received = { quota: { ids: [], alerts: [] } };

/** The first time a dossier reaches the CAF, sent by the citizen or completed at the desk. */
export async function recordReceived(tx: Database, s: Services, row: CaseRow): Promise<Received> {
  return {
    notificationId: await enqueueSubmissionReceipt(tx, s, row),
    quota: await enqueueUsageAlerts(tx, s, row.organizationId, new Date(row.submittedAt!)),
  };
}

/** After the commit: deliveries and automatic readings, none of which may undo the submission. */
export async function announceReceived(s: Services, row: CaseRow, received: Received) {
  logUsageAlerts(row.organizationId, received.quota.alerts);
  for (const id of received.quota.ids) scheduleNotificationDelivery(s, id);
  scheduleNotificationDelivery(s, received.notificationId);
  scheduleCopilot(s, row);
  if (!s.background) await refreshConsistency(s, row);
}
