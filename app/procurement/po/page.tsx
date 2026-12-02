import { db } from "@/lib/db";
import { purchaseOrders, demands, suppliers, grns } from "@/lib/schema";
import { asc, desc, eq, isNotNull } from "drizzle-orm";
import { requireModule } from "@/lib/pageGuard";
import { ensureProcurementTables, docNoLabel, grrInvoicePending } from "@/lib/procurement";
import PoClient from "./PoClient";

export const dynamic = "force-dynamic";

export default async function PoPage() {
  await requireModule("po");
  await ensureProcurementTables();
  const [rows, openDemands, supplierList, grrRows] = await Promise.all([
    db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.poNo)),
    db.select().from(demands).where(eq(demands.status, "open")).orderBy(desc(demands.demandNo)),
    db.select().from(suppliers).orderBy(asc(suppliers.name)),
    db.select({ id: grns.id, grnNo: grns.grnNo, registered: grns.registered, poId: grns.poId, invNo: grns.invNo, date: grns.date })
      .from(grns).where(isNotNull(grns.poId)).orderBy(grns.grnNo),
  ]);
  // Each PO with the GRR(s) made against it, so the list can show which POs have none yet.
  const byPo = new Map<number, { id: number; label: string; invoicePending: boolean; date: string }[]>();
  for (const g of grrRows) {
    const list = byPo.get(g.poId!) ?? [];
    list.push({ id: g.id, label: docNoLabel(g.grnNo, g.registered), invoicePending: grrInvoicePending(g), date: String(g.date).slice(0, 10) });
    byPo.set(g.poId!, list);
  }
  const withGrrs = rows.map(p => ({ ...p, grrs: byPo.get(p.id) ?? [] }));
  return <PoClient rows={withGrrs} openDemands={openDemands} suppliers={supplierList} />;
}
