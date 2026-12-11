import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { purchaseOrders, demands, grns } from "@/lib/schema";
import { guardWrite, getSession } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables, poWholeDiscount, PO_DEFAULT_REMARKS, recomputePoStatus, syncSupplierFromPo, docNoLabel } from "@/lib/procurement";
import { archivePo } from "@/lib/procurementArchive";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const [row] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, parseInt(id)));
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ po: row });
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("po");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  const items = Array.isArray(b.items) ? b.items : [];
  // Whole-PO discount as typed ("5000" or "5%"); the Rs is worked out here from the lines.
  const discountText = String(b.discountText ?? "").trim().slice(0, 20) || null;
  // Manual demand ref (printed on the PO), same rule as create.
  let demandNo: number | null = null;
  if (b.demandNo != null && String(b.demandNo).trim() !== "") {
    const n = parseInt(String(b.demandNo), 10);
    if (!isNaN(n)) demandNo = n;
  }
  // The tax status (which list / sequence the PO belongs to) is fixed at
  // creation — editing never moves a PO between the registered and
  // unregistered lists, which would break its number. Keep the stored value.
  const [existing] = await db.select({ registered: purchaseOrders.registered, poNo: purchaseOrders.poNo })
    .from(purchaseOrders).where(eq(purchaseOrders.id, parseInt(id)));
  // Unregistered POs can have their number set by hand (blank = keep current).
  const manualNo = existing?.registered === false ? String(b.manualPoNo ?? "").replace(/[^0-9]/g, "") : "";
  await db.update(purchaseOrders).set({
    ...(manualNo !== "" ? { poNo: parseInt(manualNo, 10) } : {}),
    date: b.date || new Date().toISOString().slice(0, 10),
    demandNo,
    demandByName: b.demandByName || null,
    supplierName: b.supplierName || null,
    supplierBrand: b.supplierBrand || null,
    supplierAddress: b.supplierAddress || null,
    supplierContact: b.supplierContact || null,
    supplierPhone: b.supplierPhone || null,
    supplierConcernedPerson: b.supplierConcernedPerson || null,
    supplierNtn: b.supplierNtn || null,
    supplierStrn: b.supplierStrn || null,
    expectedDate: b.expectedDate || null,
    specification: b.specification || null,
    terms: b.terms || null,
    discount: poWholeDiscount(items, discountText),
    discountText,
    orderPlacedBy: b.orderPlacedBy || null,
    approvedBy: b.approvedBy || null,
    remarks: b.remarks ?? PO_DEFAULT_REMARKS,
    items: JSON.stringify(items),
  }).where(eq(purchaseOrders.id, parseInt(id)));
  // The items (quantities) may have changed under GRRs already booked against
  // this PO, so its stored status is worked out again from what was received.
  await recomputePoStatus(parseInt(id));
  await syncSupplierFromPo(b.supplierName, {
    registered: existing?.registered, ntn: b.supplierNtn, strn: b.supplierStrn, address: b.supplierAddress, phone: b.supplierPhone,
    brand: b.supplierBrand, concernedPerson: b.supplierConcernedPerson,
  });
  const shownNo = manualNo !== "" ? parseInt(manualNo, 10) : existing?.poNo;
  await logActivity({ user: guard, action: "po.update", summary: `edited PO #${docNoLabel(shownNo, existing?.registered)}${b.supplierName ? ` (${String(b.supplierName).trim()})` : ""}` });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("po.delete");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const poId = parseInt(id);

  // Note the linked demand + tax status before deleting.
  const [po] = await db.select({ demandId: purchaseOrders.demandId, demandNo: purchaseOrders.demandNo, registered: purchaseOrders.registered,
    poNo: purchaseOrders.poNo, supplierName: purchaseOrders.supplierName })
    .from(purchaseOrders).where(eq(purchaseOrders.id, poId));
  if (!po) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // GRRs raised against this PO decide how deletion behaves:
  //  • Unregistered PO  → its GRRs are deleted with it (auto-cascade).
  //  • Registered PO    → blocked while GRRs exist; delete the GRRs first, so
  //    received-goods records are never silently discarded.
  const linkedGrns = await db.select({ id: grns.id }).from(grns).where(eq(grns.poId, poId));
  if (linkedGrns.length) {
    if (po.registered !== false) {
      return NextResponse.json({
        error: `This PO has ${linkedGrns.length} GRR(s). Delete the GRR(s) first, then delete the PO.`,
      }, { status: 409 });
    }
  }
  // Moved to the Archive with its GRRs (an unregistered PO's go with it), not erased: it can be restored from there.
  await archivePo(poId, guard);

  // Deleting a demand's only PO should re-open that demand so a new PO can be
  // raised for it. Only revert when no *other* PO still references the demand.
  let demandNote = po.demandNo != null ? ` — it was for Demand #${po.demandNo}` : "";
  if (po?.demandId) {
    const [other] = await db.select({ id: purchaseOrders.id }).from(purchaseOrders)
      .where(and(eq(purchaseOrders.demandId, po.demandId), ne(purchaseOrders.id, poId)))
      .limit(1);
    if (!other) await db.update(demands).set({ status: "open" }).where(eq(demands.id, po.demandId));
    // The demand's own number (the PO's typed reference can differ or be blank).
    const [dm] = await db.select({ demandNo: demands.demandNo }).from(demands).where(eq(demands.id, po.demandId));
    // "made from Demand #N" is read back by lib/procurementTrace.ts — keep that wording.
    demandNote = ` — made from Demand #${dm?.demandNo ?? po.demandNo ?? "?"}${other ? ", which still has another PO" : ", which is open again"}`;
  }

  await logActivity({ user: guard, action: "po.delete",
    summary: `deleted PO #${docNoLabel(po.poNo, po.registered)}${po.supplierName ? ` (${po.supplierName.trim()})` : ""}${demandNote} — moved to the Archive${linkedGrns.length ? `, with its ${linkedGrns.length === 1 ? "GRR" : `${linkedGrns.length} GRRs`}` : ""}` });
  return NextResponse.json({ ok: true });
}
