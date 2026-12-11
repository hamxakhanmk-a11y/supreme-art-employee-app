import { db } from "@/lib/db";
import { demands, purchaseOrders } from "@/lib/schema";
import { desc } from "drizzle-orm";
import { requireModule } from "@/lib/pageGuard";
import { ensureProcurementTables, posByDemand, docNoLabel, fmtDate } from "@/lib/procurement";
import { loadDeletedPos, deletedPoText } from "@/lib/procurementTrace";
import DemandClient from "./DemandClient";

export const dynamic = "force-dynamic";

export default async function DemandPage() {
  await requireModule("demand");
  await ensureProcurementTables();
  const [rows, poRows] = await Promise.all([
    db.select().from(demands).orderBy(desc(demands.demandNo)),
    db.select({ id: purchaseOrders.id, poNo: purchaseOrders.poNo, registered: purchaseOrders.registered,
      demandId: purchaseOrders.demandId, demandNo: purchaseOrders.demandNo, date: purchaseOrders.date, status: purchaseOrders.status, supplierName: purchaseOrders.supplierName })
      .from(purchaseOrders).orderBy(purchaseOrders.poNo),
  ]);
  // Each demand with the PO(s) made against it, so the list can show which demands have none yet.
  const byDemand = posByDemand(rows, poRows);
  // A demand marked Ordered with no PO left: its deleted PO, when the Activity Log proves it.
  const deleted = await loadDeletedPos(rows, poRows);
  const withPos = rows.map(d => ({ ...d, deletedPo: deleted.has(d.id) ? deletedPoText(deleted.get(d.id)!, fmtDate) : null, pos: (byDemand.get(d.id) ?? []).map(p => ({ id: p.id, label: docNoLabel(p.poNo, p.registered), date: String(p.date).slice(0, 10), cancelled: p.status === "cancelled", supplier: p.supplierName || "" })) }));
  return <DemandClient rows={withPos} />;
}
