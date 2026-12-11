import { db } from "@/lib/db";
import { purchaseOrders, grns, demands } from "@/lib/schema";
import {
  ensureProcurementTables, parseItems, computePoReceipts, docNoLabel, parseInspection, posByDemand, grrInvoicePending, fmtDate,
  type PoItem, type GrnItem, type DemandItem,
} from "@/lib/procurement";
import { loadDeletedPos, deletedPoText } from "@/lib/procurementTrace";
import ProcurementReportClient, { type MasterRow, type GrrRef } from "./ProcurementReportClient";
import { requireModule } from "@/lib/pageGuard";
import { karachiNow } from "@/lib/gateTime";

export const dynamic = "force-dynamic";

type SP = { from?: string; to?: string };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const normDesc = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const day = (d: unknown) => String(d ?? "").slice(0, 10);

export default async function ProcurementReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  // The layout now only requires "either report", so this one guards itself —
  // a role holding just `suppliers` must not land on the master report.
  await requireModule("reports.procurement");
  const sp = await searchParams;
  const today = karachiNow().date;
  const from = ISO.test(sp.from || "") ? sp.from! : `${today.slice(0, 8)}01`;
  const to = ISO.test(sp.to || "") ? sp.to! : today;
  const inRange = (d: unknown) => { const x = day(d); return !!x && x >= from && x <= to; };

  await ensureProcurementTables();
  // Everything made in the range: a demand, PO or GRR dated in it brings in its whole chain, so a PO with
  // no GRR, a GRR whose invoice is pending, and a demand no PO was made against all show. The tables are
  // read whole (they are small) so a chain is complete whichever of its documents falls in the range.
  const [ds, ps, gs] = await Promise.all([db.select().from(demands), db.select().from(purchaseOrders), db.select().from(grns)]);

  const demandById = new Map(ds.map(d => [d.id, d]));
  const posOf = posByDemand(ds, ps);
  const deletedPos = await loadDeletedPos(ds, ps);   // demands whose PO the Activity Log shows deleted
  const demandOfPo = new Map<number, (typeof ds)[number]>();
  for (const [demandId, list] of posOf) for (const p of list) demandOfPo.set(p.id, demandById.get(demandId)!);
  const grnsOf = new Map<number, (typeof gs)[number][]>();
  for (const g of gs) if (g.poId != null) grnsOf.set(g.poId, [...(grnsOf.get(g.poId) ?? []), g]);

  const grnRef = (g: (typeof gs)[number]): GrrRef => ({
    id: g.id, label: docNoLabel(g.grnNo, g.registered), date: day(g.date), gatePass: g.gatePassNo || "", invNo: g.invNo || "",
    dcNo: g.dcNo || "", qc: parseInspection(g.inspection).result, invoicePending: grrInvoicePending(g),
  });

  const rows: MasterRow[] = [];

  // POs: one row per PO line item, traced Demand → PO → GRR with a received status.
  for (const p of ps) {
    const poGrns = grnsOf.get(p.id) ?? [];
    const demand = demandOfPo.get(p.id);
    if (!inRange(p.date) && !(demand && inRange(demand.date)) && !poGrns.some(g => inRange(g.date))) continue;

    const poItems = parseItems<PoItem>(p.items);
    const receipts = computePoReceipts(poItems, poGrns.flatMap(g => parseItems<GrnItem>(g.items)));

    // Which GRR(s) received each PO line (match by poSrNo, else by description).
    const srByDesc = new Map<string, number>();
    for (const it of poItems) {
      const d = normDesc(it.description || it.item || "");
      if (d && !srByDesc.has(d)) srByDesc.set(d, it.srNo);
    }
    const grnsBySr = new Map<number, Map<number, GrrRef>>();
    for (const g of poGrns) {
      const ref = grnRef(g);
      for (const it of parseItems<GrnItem>(g.items)) {
        let sr = it.poSrNo;
        if (sr == null) sr = srByDesc.get(normDesc(it.item || ""));
        if (sr == null) continue;
        if (!grnsBySr.has(sr)) grnsBySr.set(sr, new Map());
        grnsBySr.get(sr)!.set(g.id, ref);
      }
    }

    const base = {
      supplier: p.supplierName || "",
      demandNo: p.demandNo != null ? String(p.demandNo) : demand ? String(demand.demandNo) : "",
      demandId: demand?.id ?? null, demandDate: demand ? day(demand.date) : "",
      poNo: docNoLabel(p.poNo, p.registered), poId: p.id, poDate: day(p.date), date: day(p.date),
    };
    // A PO cancelled on the PO tab: every line shows Cancelled, with when, who and why.
    if (p.status === "cancelled") {
      const cancelNote = ["PO cancelled" + (p.cancelledAt ? ` ${fmtDate(day(p.cancelledAt))}` : ""), p.cancelledBy ? `by ${p.cancelledBy}` : "", p.cancelReason ? `— ${p.cancelReason}` : ""].filter(Boolean).join(" ");
      if (!poItems.length) rows.push({ ...base, description: "", grns: poGrns.map(grnRef), status: "cancelled", cancelNote });
      for (const it of poItems) rows.push({ ...base, description: it.description || it.item || "", grns: [], status: "cancelled", cancelNote });
      continue;
    }

    if (poItems.length === 0) {
      // No line items — still show the PO with all its GRRs (if any).
      rows.push({ ...base, description: "", grns: poGrns.map(grnRef), status: poGrns.length ? "partial" : "none" });
      continue;
    }

    poItems.forEach((it, i) => {
      const r = receipts[i];
      // Status keys off the actual received quantity: nothing received → "not
      // received", even if a GRR merely lists the line with a blank/0 qty.
      const status: MasterRow["status"] = (r.fulfilled && r.received > 0) ? "received"
        : r.received > 0 ? "partial" : "none";
      rows.push({ ...base, description: it.description || it.item || "", grns: [...(grnsBySr.get(it.srNo)?.values() ?? [])], status });
    });
  }

  // Demands in the range that no PO was made against: one row per item, "No PO" — or "Cancelled" when the
  // demand was cancelled. A closed one is left out.
  for (const d of ds) {
    if (!inRange(d.date) || posOf.has(d.id) || d.status === "closed") continue;
    const items = parseItems<DemandItem>(d.items).filter(it => (it.material || "").trim());
    const base = { supplier: "", demandNo: String(d.demandNo), demandId: d.id, demandDate: day(d.date),
      poNo: "", poId: null, poDate: "", date: day(d.date), grns: [], status: d.status === "cancelled" ? "cancelled" as const : "nopo" as const,
      deletedPo: deletedPos.has(d.id) ? deletedPoText(deletedPos.get(d.id)!, fmtDate) : undefined,
      cancelNote: d.status === "cancelled" ? [d.cancelledAt ? `Cancelled ${fmtDate(day(d.cancelledAt))}` : "Cancelled", d.cancelledBy ? `by ${d.cancelledBy}` : "", d.cancelReason ? `— ${d.cancelReason}` : ""].filter(Boolean).join(" ") : undefined };
    if (!items.length) rows.push({ ...base, description: "" });
    for (const it of items) rows.push({ ...base, description: it.quantity ? `${it.material} (${it.quantity})` : it.material });
  }

  // GRRs in the range made without a PO.
  for (const g of gs) {
    if (g.poId != null || !inRange(g.date)) continue;
    const ref = grnRef(g);
    const items = parseItems<GrnItem>(g.items).filter(it => (it.item || "").trim());
    const base = { supplier: "", demandNo: "", demandId: null, demandDate: "", poNo: "", poId: null, poDate: "", date: day(g.date), grns: [ref], status: "received" as const };
    if (!items.length) rows.push({ ...base, description: "" });
    for (const it of items) rows.push({ ...base, description: it.item });
  }

  // Newest first (by the row's date: the PO's, else the demand's or GRR's), then by PO number, then line order.
  rows.sort((a, b) => (a.date === b.date ? b.poNo.localeCompare(a.poNo, undefined, { numeric: true }) : b.date.localeCompare(a.date)));

  return <ProcurementReportClient rows={rows} from={from} to={to} />;
}
