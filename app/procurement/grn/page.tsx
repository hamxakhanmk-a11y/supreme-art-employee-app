import { db } from "@/lib/db";
import { grns, purchaseOrders, suppliers } from "@/lib/schema";
import { and, desc, isNotNull, notInArray } from "drizzle-orm";
import { requireModule } from "@/lib/pageGuard";
import { ensureProcurementTables, loadChecklist, parseItems, computePoReceipts, type PoItem, type GrnItem } from "@/lib/procurement";
import { karachiNow } from "@/lib/gateTime";
import { reminderDue, waNumber, daysBetween } from "@/lib/invoiceReminder";
import GrnClient from "./GrnClient";

// A timestamp's day in Karachi (YYYY-MM-DD).
const karachiDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export const dynamic = "force-dynamic";

export default async function GrnPage() {
  await requireModule("grn");
  await ensureProcurementTables();
  const [rows, pos, checklist] = await Promise.all([
    db.select().from(grns).orderBy(desc(grns.grnNo)),
    // POs whose goods are in (marked received on the PO tab) and not yet all on GRRs — fully received &
    // closed ones drop out of the picker.
    db.select().from(purchaseOrders)
      .where(and(notInArray(purchaseOrders.status, ["received", "closed", "cancelled"]), isNotNull(purchaseOrders.receivedAt)))
      .orderBy(desc(purchaseOrders.poNo)),
    loadChecklist(),
  ]);

  // For each open PO, work out which lines are still outstanding (and by how
  // much) so the GRN picker only offers what hasn't been received yet.
  const openPos = pos.map(p => {
    const poItems = parseItems<PoItem>(p.items);
    const grnItems = rows.filter(g => g.poId === p.id).flatMap(g => parseItems<GrnItem>(g.items));
    const outstanding = computePoReceipts(poItems, grnItems)
      .filter(r => !r.fulfilled)
      .map(r => ({
        poSrNo: r.srNo,
        item: r.description,
        uom: r.uom,
        remaining: r.remaining != null ? String(r.remaining) : "",
        ordered: r.orderedRaw,
      }));
    return { id: p.id, poNo: p.poNo, registered: p.registered, supplierName: p.supplierName, outstanding };
  }).filter(p => p.outstanding.length > 0);

  // Each GRR's supplier: its PO's; a GRR made without a PO keeps the one typed on its lines, if any.
  const [poList, dir] = await Promise.all([
    db.select({ id: purchaseOrders.id, supplierName: purchaseOrders.supplierName, status: purchaseOrders.status,
      phone: purchaseOrders.supplierPhone, person: purchaseOrders.supplierConcernedPerson }).from(purchaseOrders),
    db.select({ name: suppliers.name, contact: suppliers.contact, person: suppliers.concernedPerson }).from(suppliers),
  ]);
  const poById = new Map(poList.map(p => [p.id, p]));
  const poSupplier = new Map(poList.map(p => [p.id, p.supplierName || ""]));
  const poPartial = new Set(poList.filter(p => p.status === "partial").map(p => p.id));   // its PO only partly received
  const dirByName = new Map(dir.map(s => [s.name.trim().toLowerCase(), s]));
  const today = karachiNow().date;
  const withSupplier = rows.map(g => {
    const supplierName = (g.poId != null ? poSupplier.get(g.poId) : "")
      || [...new Set(parseItems<GrnItem & { supplierName?: string }>(g.items).map(it => (it.supplierName || "").trim()).filter(Boolean))].join(", ");
    // Invoice reminder: who to WhatsApp — the PO's Contact #, else the Supplier Directory's, else a number typed for this GRR.
    const po = g.poId != null ? poById.get(g.poId) : undefined;
    const ds = dirByName.get(supplierName.trim().toLowerCase());
    const remindedOn = g.invoiceRemindedAt ? karachiDay(new Date(g.invoiceRemindedAt)) : null;
    return { ...g, poPartial: g.poId != null && poPartial.has(g.poId), supplierName,
      waPhone: waNumber(po?.phone) || waNumber(ds?.contact) || waNumber(g.invoiceContactPhone),
      waPerson: (po?.person || ds?.person || "").trim() || null,
      remindDue: reminderDue(String(g.date).slice(0, 10), today, remindedOn, !!(g.invNo && g.invNo.trim())),
      remindedOn, daysPending: daysBetween(String(g.date).slice(0, 10), today) };
  });

  return <GrnClient rows={withSupplier} openPos={openPos} checklist={checklist} />;
}
