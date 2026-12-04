import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/guard";

/** The activity log: who changed what, newest first. Admins only. */
export async function GET(request: Request) {
  const { denied } = await requireAdmin();
  if (denied) return denied;
  const url = new URL(request.url);
  const entity = url.searchParams.get("entity") || undefined;
  const q = url.searchParams.get("q")?.trim() || undefined;
  const before = url.searchParams.get("before");
  const take = Math.min(200, Math.max(1, Number(url.searchParams.get("take") ?? 100) || 100));
  const rows = await db.activityLog.findMany({
    where: {
      ...(entity ? { entity } : {}),
      ...(before ? { at: { lt: new Date(before) } } : {}),
    },
    orderBy: { at: "desc" },
    take: q ? 2000 : take,
  });
  // text search in memory (works the same on Postgres and SQLite)
  const needle = q?.toLowerCase();
  const hits = needle ? rows.filter((r) => r.summary.toLowerCase().includes(needle) || r.actorName.toLowerCase().includes(needle)).slice(0, take) : rows;
  return NextResponse.json(
    hits.map((r) => ({ ...r, details: r.details ? safeJson(r.details) : null })),
  );
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
