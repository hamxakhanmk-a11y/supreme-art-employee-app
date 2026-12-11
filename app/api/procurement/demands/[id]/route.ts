import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { demands } from "@/lib/schema";
import { guardWrite, getSession } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables, parseItems } from "@/lib/procurement";
import { archiveDemand } from "@/lib/procurementArchive";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const [row] = await db.select().from(demands).where(eq(demands.id, parseInt(id)));
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ demand: row });
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("demand");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  const items = Array.isArray(b.items) ? b.items : [];
  await db.update(demands).set({
    date: b.date || new Date().toISOString().slice(0, 10),
    requiredBy: b.requiredBy || null,
    demandBy: b.demandBy || null,
    department: b.department || null,
    preparedBy: b.preparedBy || null,
    approvedBy: b.approvedBy || null,
    sectionIncharge: b.sectionIncharge || null,
    items: JSON.stringify(items),
  }).where(eq(demands.id, parseInt(id)));
  const [d] = await db.select({ demandNo: demands.demandNo }).from(demands).where(eq(demands.id, parseInt(id)));
  const who = [b.demandBy, b.department].filter(Boolean).join(" · ");
  await logActivity({ user: guard, action: "demand.update", summary: `edited Demand #${d?.demandNo ?? "?"}${who ? ` (${who})` : ""}` });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("demand.delete");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const [d] = await db.select({ demandNo: demands.demandNo, demandBy: demands.demandBy, department: demands.department, items: demands.items })
    .from(demands).where(eq(demands.id, parseInt(id)));
  // Moved to the Archive, not erased: it can be restored from there.
  if (!(await archiveDemand(parseInt(id), guard))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const items = d ? parseItems<{ material?: string }>(d.items).filter(it => (it.material || "").trim()).length : 0;
  const what = [d?.demandBy, d?.department, items ? `${items} item${items === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
  await logActivity({ user: guard, action: "demand.delete", summary: `deleted Demand #${d?.demandNo ?? "?"}${what ? ` (${what})` : ""} — moved to the Archive` });
  return NextResponse.json({ ok: true });
}
