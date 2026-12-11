import { NextResponse } from "next/server";
import { eq, and, ne, or, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { demands, purchaseOrders, grns } from "@/lib/schema";
import { guardWrite } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables, docNoLabel, fmtDate, recomputePoStatus } from "@/lib/procurement";
import { karachiNow } from "@/lib/gateTime";

export const dynamic = "force-dynamic";

type Po = typeof purchaseOrders.$inferSelect;

async function loadPo(raw: string): Promise<Po | null> {
  const id = parseInt(raw);
  if (isNaN(id)) return null;
  const [p] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  return p ?? null;
}

// The demand a PO belongs to, linked the way the tabs link them: picked from the list (its id), else its number typed.
async function demandOf(p: Po) {
  if (p.demandId != null) {
    const [d] = await db.select().from(demands).where(eq(demands.id, p.demandId));
    return d ?? null;
  }
  if (p.demandNo != null) {
    const [d] = await db.select().from(demands).where(eq(demands.demandNo, p.demandNo)).limit(1);
    return d ?? null;
  }
  return null;
}

// Another PO, not cancelled, still made against the demand.
async function otherLivePo(d: { id: number; demandNo: number }, poId: number) {
  const [{ n }] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(purchaseOrders)
    .where(and(ne(purchaseOrders.id, poId), ne(purchaseOrders.status, "cancelled"),
      or(eq(purchaseOrders.demandId, d.id), and(isNull(purchaseOrders.demandId), eq(purchaseOrders.demandNo, d.demandNo)))));
  return Number(n) > 0;
}

// POST /api/procurement/pos/[id]/cancel { reason? } — the PO is cancelled: nothing more will come against it.
// Only while no GRR is made and the goods aren't marked received. It stays on the PO list as Cancelled; its
// demand goes back to Open (unless another PO still serves it), so a new PO can be made or the demand cancelled.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("po.cancel");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const p = await loadPo((await ctx.params).id);
  if (!p) return NextResponse.json({ error: "PO not found" }, { status: 404 });
  const label = docNoLabel(p.poNo, p.registered);
  if (p.status === "cancelled") return NextResponse.json({ error: "It's already cancelled." }, { status: 400 });
  if (p.status === "closed") return NextResponse.json({ error: `PO #${label} is closed — it can't be cancelled.` }, { status: 400 });
  const [{ n }] = await db.select({ n: sql<number>`COUNT(*)::int` }).from(grns).where(eq(grns.poId, p.id));
  if (Number(n) > 0) return NextResponse.json({ error: `A GRR has been made against PO #${label} — it can't be cancelled.` }, { status: 400 });
  if (p.receivedAt) return NextResponse.json({ error: `PO #${label} is marked received. Take it back to Pending first, then cancel it.` }, { status: 400 });

  const b = await req.json().catch(() => ({}));
  const reason = String(b.reason ?? "").trim().slice(0, 500) || null;
  await db.update(purchaseOrders).set({ status: "cancelled", cancelledAt: karachiNow().date, cancelledBy: guard.name, cancelReason: reason })
    .where(eq(purchaseOrders.id, p.id));

  const d = await demandOf(p);
  let note = "";
  if (d) {
    const other = await otherLivePo(d, p.id);
    if (!other && d.status === "ordered") await db.update(demands).set({ status: "open" }).where(eq(demands.id, d.id));
    note = ` — Demand #${d.demandNo} ${other ? "still has another PO" : d.status === "ordered" ? "is open again" : `is ${d.status}`}`;
  }
  await logActivity({ user: guard, action: "po.cancel",
    summary: `cancelled PO #${label}${p.supplierName ? ` (${p.supplierName.trim()})` : ""}${reason ? `, reason: ${reason}` : ""}${note}` });
  return NextResponse.json({ ok: true });
}

// DELETE — restore a cancelled PO: it is live again and its demand is Ordered again.
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("po.cancel");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const p = await loadPo((await ctx.params).id);
  if (!p) return NextResponse.json({ error: "PO not found" }, { status: 404 });
  if (p.status !== "cancelled") return NextResponse.json({ error: "It isn't cancelled." }, { status: 400 });
  const d = await demandOf(p);
  if (d?.status === "cancelled") return NextResponse.json({ error: `Demand #${d.demandNo} it was made from is cancelled. Restore the demand first.` }, { status: 400 });

  await db.update(purchaseOrders).set({ status: "open", cancelledAt: null, cancelledBy: null, cancelReason: null }).where(eq(purchaseOrders.id, p.id));
  await recomputePoStatus(p.id);
  if (d && d.status === "open") await db.update(demands).set({ status: "ordered" }).where(eq(demands.id, d.id));
  const label = docNoLabel(p.poNo, p.registered);
  await logActivity({ user: guard, action: "po.cancel.undo",
    summary: `restored PO #${label}${p.supplierName ? ` (${p.supplierName.trim()})` : ""} (was cancelled${p.cancelledAt ? ` ${fmtDate(String(p.cancelledAt).slice(0, 10))}` : ""})${d && d.status === "open" ? ` — Demand #${d.demandNo} is ordered again` : ""}` });
  return NextResponse.json({ ok: true });
}
