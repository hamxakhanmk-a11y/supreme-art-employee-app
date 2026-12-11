import { NextResponse } from "next/server";
import { eq, or, and, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { demands, purchaseOrders } from "@/lib/schema";
import { guardWrite } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables, fmtDate } from "@/lib/procurement";
import { karachiNow } from "@/lib/gateTime";

export const dynamic = "force-dynamic";

async function loadDemand(raw: string) {
  const id = parseInt(raw);
  if (isNaN(id)) return null;
  const [d] = await db.select().from(demands).where(eq(demands.id, id));
  return d ?? null;
}

// POs made against the demand and not cancelled: from the picker (its id) or with its number typed by hand.
async function poCount(d: { id: number; demandNo: number }) {
  const [{ n }] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(purchaseOrders)
    .where(and(ne(purchaseOrders.status, "cancelled"), or(eq(purchaseOrders.demandId, d.id), and(isNull(purchaseOrders.demandId), eq(purchaseOrders.demandNo, d.demandNo)))));
  return Number(n);
}

// POST /api/procurement/demands/[id]/cancel { reason? } — the demand is cancelled: nothing will be ordered
// against it. Only while no PO is made against it (a PO already made is cancelled on the PO tab first).
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("demand.cancel");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const d = await loadDemand((await ctx.params).id);
  if (!d) return NextResponse.json({ error: "Demand not found" }, { status: 404 });
  if (d.status === "cancelled") return NextResponse.json({ error: "It's already cancelled." }, { status: 400 });
  if (await poCount(d) > 0) return NextResponse.json({ error: `A PO has been made against Demand #${d.demandNo} — cancel the PO on the PO tab first.` }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  const reason = String(b.reason ?? "").trim().slice(0, 500) || null;
  const today = karachiNow().date;
  await db.update(demands).set({ status: "cancelled", cancelledAt: today, cancelledBy: guard.name, cancelReason: reason }).where(eq(demands.id, d.id));
  await logActivity({ user: guard, action: "demand.cancel", summary: `cancelled Demand #${d.demandNo}${d.demandBy ? ` (${d.demandBy})` : ""}${reason ? ` — ${reason}` : ""}` });
  return NextResponse.json({ ok: true });
}

// DELETE — restore a cancelled demand: it is open again and can be picked on a new PO.
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("demand.cancel");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const d = await loadDemand((await ctx.params).id);
  if (!d) return NextResponse.json({ error: "Demand not found" }, { status: 404 });
  if (d.status !== "cancelled") return NextResponse.json({ error: "It isn't cancelled." }, { status: 400 });
  await db.update(demands).set({ status: "open", cancelledAt: null, cancelledBy: null, cancelReason: null }).where(eq(demands.id, d.id));
  await logActivity({ user: guard, action: "demand.cancel.undo", summary: `restored Demand #${d.demandNo} (was cancelled ${d.cancelledAt ? fmtDate(String(d.cancelledAt).slice(0, 10)) : ""})`.replace(" ()", "") });
  return NextResponse.json({ ok: true });
}
