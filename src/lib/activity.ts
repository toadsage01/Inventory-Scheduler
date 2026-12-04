import { db } from "@/lib/db";

export interface Actor {
  id?: string | null;
  name?: string | null;
}

/**
 * Write one row to the activity log. Never throws: a lost log row must
 * not break the change it describes.
 */
export async function logActivity(
  actor: Actor | null,
  action: string,
  entity: string,
  entityId: string | null,
  summary: string,
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.activityLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorName: (actor?.name ?? "System").slice(0, 120),
        action,
        entity,
        entityId,
        summary: summary.slice(0, 500),
        details: details ? JSON.stringify(details).slice(0, 8000) : null,
      },
    });
  } catch {
    // best effort
  }
}

/** Fields that changed between two plain objects, for the log's details. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    const a = before[key];
    const b = after[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) out[key] = { from: a ?? null, to: b ?? null };
  }
  return out;
}
