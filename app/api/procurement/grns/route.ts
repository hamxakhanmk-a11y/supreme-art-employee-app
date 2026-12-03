import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { grns, purchaseOrders } from "@/lib/schema";
import { guardWrite, getSession } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables, nextGrnNo, recomputePoStatus, cleanInspection, docNoLabel } from "@/lib/procurement";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  await ensureProcurementTables();
  const rows = await db.select().from(grns).orderBy(desc(grns.grnNo));
  return NextResponse.json({ grns: rows });
}

export async function POST(req: Request) {
  const guard = await guardWrite("grn");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const b = await req.json().catch(() => ({}));

  // A GRR belongs to the same list as its PO. When a PO is picked we inherit
  // its tax status; otherwise (standalone) we take it from the list the user
  // is in. Registered and unregistered GRRs are numbered as separate sequences.
  let registered = b.registered === true ? true : b.registered === false ? false : null;

  // Optional link to a PO (picker) — stamps its number and marks it received.
  let poId: number | null = null;
  let poNo: number | null = null;
  if (b.poId) {
    const [p] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, Number(b.poId)));
    if (p) {
      if (p.status === "cancelled") {
        return NextResponse.json({ error: `PO #${docNoLabel(p.poNo, p.registered)} is cancelled — restore it on the PO tab first.` }, { status: 400 });
      }
      if (!p.receivedAt) {
        return NextResponse.json({ error: `PO #${docNoLabel(p.poNo, p.registered)} isn't marked received yet — mark it received on the PO tab when the goods arrive, then make its GRR.` }, { status: 400 });
      }
      poId = p.id; poNo = p.poNo; registered = p.registered;
    }
  }
  // Manual "PO Ref No" — overrides / fills the number when typed by hand.
  if (b.poNo != null && String(b.poNo).trim() !== "") {
    const n = parseInt(String(b.poNo), 10);
    if (!isNaN(n)) poNo = n;
  }

  if (registered === null) {
    return NextResponse.json({ error: "Choose the Registered or Unregistered list first." }, { status: 400 });
  }
  // Unregistered GRRs may be numbered by hand (the "u" is display-only); blank =
  // auto. Registered GRRs are always auto.
  const manualNo = registered === false ? String(b.manualGrnNo ?? "").replace(/[^0-9]/g, "") : "";
  const grnNo = manualNo !== "" ? parseInt(manualNo, 10) : await nextGrnNo(registered);

  const items = Array.isArray(b.items) ? b.items : [];
  const [row] = await db.insert(grns).values({
    grnNo,
    poId,
    poNo,
    registered,
    gatePassNo: b.gatePassNo || null,
    invNo: b.invNo || null,
    dcNo: String(b.dcNo || "").trim().slice(0, 60) || null,
    // The inspection travels with the GRR; only its known fields are kept.
    inspection: JSON.stringify(cleanInspection(b.inspection)),
    date: b.date || new Date().toISOString().slice(0, 10),
    receivedBy: b.receivedBy || null,
    verifiedBy: b.verifiedBy || null,
    items: JSON.stringify(items),
    createdByUserId: guard.id,
    createdByName: guard.name,
  }).returning();

  // Reconcile the source PO — partial vs fully received, based on all its GRNs.
  await recomputePoStatus(poId);

  await logActivity({
    user: guard, action: "grn.create",
    summary: `created GRR #${grnNo}${poNo ? ` (for PO #${poNo})` : ""}`,
  });
  return NextResponse.json({ grn: row });
}
