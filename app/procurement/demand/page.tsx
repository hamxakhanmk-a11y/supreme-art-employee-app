import { db } from "@/lib/db";
import { demands, purchaseOrders } from "@/lib/schema";
import { desc } from "drizzle-orm";
import { requireModule } from "@/lib/pageGuard";
import { ensureProcurementTables, posByDemand, docNoLabel } from "@/lib/procurement";
import DemandClient from "./DemandClient";

export const dynamic = "force-dynamic";

export default async function DemandPage() {
  await requireModule("demand");
  await ensureProcurementTables();
  const [rows, poRows] = await Promise.all([
    db.select().from(demands).orderBy(desc(demands.demandNo)),
    db.select({ id: purchaseOrders.id, poNo: purchaseOrders.poNo, registered: purchaseOrders.registered,
      demandId: purchaseOrders.demandId, demandNo: purchaseOrders.demandNo, date: purchaseOrders.date })
      .from(purchaseOrders).orderBy(purchaseOrders.poNo),
  ]);
  // Each demand with the PO(s) made against it, so the list can show which demands have none yet.
  const byDemand = posByDemand(rows, poRows);
  const withPos = rows.map(d => ({ ...d, pos: (byDemand.get(d.id) ?? []).map(p => ({ id: p.id, label: docNoLabel(p.poNo, p.registered), date: String(p.date).slice(0, 10) })) }));
  return <DemandClient rows={withPos} />;
}
