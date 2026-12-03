// Procurement check — the owner dashboard's tally of demands, POs and GRRs for a period, the way it is done
// by hand: start from the demands raised, take away the ones with no PO, account for every PO that falls on
// the other side of the dates or has no demand, and arrive at the POs placed in the period; then from the
// POs to the GRRs the same way. Each step lists the documents behind it, and the end of each ledger is
// compared with a plain count of the documents dated in the period (the same count the Demand, PO and GRR
// tabs show for those dates). Anything that doesn't fit a step is listed under "Needs a look".
//
// The links between documents are the ones the tabs use: a PO belongs to the demand posByDemand gives it
// (picked from the list, or the number typed by hand), a GRR to the PO whose id it carries.
import { db } from "./db";
import { demands, purchaseOrders, grns } from "./schema";
import { ensureProcurementTables, posByDemand, docNoLabel, fmtDate } from "./procurement";
import { loadDeletedPos, deletedPoText } from "./procurementTrace";

export type DocRef = { kind: "demand" | "po" | "grr"; id: number; no: string; date: string; note?: string };
export type CheckLine = {
  key: string;
  op: "start" | "minus" | "plus" | "equals";
  label: string;
  hint: string;
  count: number;
  items: DocRef[];
};
export type Ledger = {
  title: string;
  lines: CheckLine[];
  computed: number;        // where the steps arrive
  actual: number;          // a plain count of the documents dated in the period
  actualLabel: string;     // what that count is ("POs dated in the period")
  balanced: boolean;
};
export type CheckIssue = { key: string; label: string; hint: string; items: DocRef[] };
export type ProcurementCheck = {
  from: string; to: string;
  demandToPo: Ledger;
  poToGrr: Ledger;
  issues: CheckIssue[];
  tabs: { demands: number; demandsWithPo: number; demandsNoPo: number; demandsCancelled: number; pos: number; posPending: number; posReceived: number; posCancelled: number; grrs: number };
};

export type CheckDemand = { id: number; demandNo: number; date: string; status: string };
export type CheckPo = { id: number; poNo: number; registered: boolean | null; date: string; demandId: number | null; demandNo: number | null; receivedAt: string | null; status?: string };
export type CheckGrr = { id: number; grnNo: number; registered: boolean | null; date: string; poId: number | null };

const day = (d: unknown) => (d == null ? "" : String(d).slice(0, 10));

/** The tally itself, from the three lists. Pure — the loader below feeds it from the database. */
export function reconcile(from: string, to: string, ds: CheckDemand[], ps: CheckPo[], gs: CheckGrr[], deletedPoLabel: Map<number, string> = new Map()): ProcurementCheck {
  const inRange = (d: string) => !!d && d >= from && d <= to;
  const dRef = (d: CheckDemand, note?: string): DocRef => ({ kind: "demand", id: d.id, no: `#${d.demandNo}`, date: day(d.date), ...(note ? { note } : {}) });
  const pRef = (p: CheckPo, note?: string): DocRef => ({ kind: "po", id: p.id, no: `#${docNoLabel(p.poNo, p.registered)}`, date: day(p.date), ...(note ? { note } : {}) });
  const gRef = (g: CheckGrr, note?: string): DocRef => ({ kind: "grr", id: g.id, no: `#${docNoLabel(g.grnNo, g.registered)}`, date: day(g.date), ...(note ? { note } : {}) });
  const byDate = (a: DocRef, b: DocRef) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no, undefined, { numeric: true });

  // ---- links, exactly as the tabs make them. A PO cancelled on the PO tab stays a PO (it is on the PO list and
  // in its count) but no longer serves its demand: the demand side counts only the live ones, as the Demand tab does.
  const isCancelledPo = (p: CheckPo) => p.status === "cancelled";
  const demandById = new Map(ds.map(d => [d.id, d]));
  const linked = posByDemand(ds, ps.filter(p => !isCancelledPo(p)));   // demand id → its live POs (ids of missing demands too)
  const linkedAll = posByDemand(ds, ps);
  const posOf = (d: CheckDemand) => linked.get(d.id) ?? [];
  const cancelledPosOf = (d: CheckDemand) => (linkedAll.get(d.id) ?? []).filter(isCancelledPo);
  const demandOfPo = new Map<number, CheckDemand>();      // live POs only
  const demandOfAnyPo = new Map<number, CheckDemand>();
  for (const [demandId, list] of linkedAll) {
    const d = demandById.get(demandId);
    if (d) for (const p of list) { demandOfAnyPo.set(p.id, d); if (!isCancelledPo(p)) demandOfPo.set(p.id, d); }
  }
  const poById = new Map(ps.map(p => [p.id, p]));
  const grrsOf = new Map<number, CheckGrr[]>();
  for (const g of gs) if (g.poId != null) grrsOf.set(g.poId, [...(grrsOf.get(g.poId) ?? []), g]);
  const grrsOfPo = (p: CheckPo) => grrsOf.get(p.id) ?? [];

  // ================= Demand → PO =================
  const demandsIn = ds.filter(d => inRange(day(d.date)));
  const hasPo = (d: CheckDemand) => posOf(d).length > 0;
  const withPo = demandsIn.filter(hasPo);
  const cancelledNoPo = demandsIn.filter(d => !hasPo(d) && d.status === "cancelled");
  const noPo = demandsIn.filter(d => !hasPo(d) && d.status !== "cancelled");
  const multiPo = withPo.filter(d => posOf(d).length > 1);
  const extraPos = multiPo.reduce((s, d) => s + posOf(d).length - 1, 0);
  const posOfDemandsIn = withPo.flatMap(d => posOf(d).map(p => ({ p, d })));
  const posOutside = posOfDemandsIn.filter(x => !inRange(day(x.p.date)));
  const posIn = ps.filter(p => inRange(day(p.date)));
  const livePosIn = posIn.filter(p => !isCancelledPo(p));
  const cancelledPosIn = posIn.filter(isCancelledPo);
  const posInForOtherDemands = livePosIn.filter(p => { const d = demandOfPo.get(p.id); return !!d && !inRange(day(d.date)); });
  const posInNoDemand = livePosIn.filter(p => !demandOfPo.has(p.id));
  const poComputed = withPo.length + extraPos - posOutside.length + posInForOtherDemands.length + posInNoDemand.length + cancelledPosIn.length;
  const cancelledNote = (d: CheckDemand) => { const c = cancelledPosOf(d); return c.length ? `PO ${c.map(p => "#" + docNoLabel(p.poNo, p.registered)).join(", ")} cancelled` : undefined; };

  const demandToPo: Ledger = {
    title: "Demand → PO",
    lines: [
      { key: "d-raised", op: "start", label: "Demands raised", hint: "Demands dated in the period", count: demandsIn.length, items: [] },
      { key: "d-cancelled", op: "minus", label: "Cancelled", hint: "Cancelled on the Demand tab, no PO made", count: cancelledNoPo.length, items: cancelledNoPo.map(d => dRef(d, cancelledNote(d))).sort(byDate) },
      { key: "d-nopo", op: "minus", label: "No PO yet", hint: "No PO made against them yet", count: noPo.length, items: noPo.map(d => dRef(d, d.status === "closed" ? "closed" : cancelledNote(d) ?? deletedPoLabel.get(d.id))).sort(byDate) },
      { key: "d-withpo", op: "equals", label: "Demands with a PO", hint: "", count: withPo.length, items: [] },
      { key: "d-extra", op: "plus", label: "Extra POs", hint: "Demands with more than one PO — each PO after the first", count: extraPos,
        items: multiPo.map(d => dRef(d, `${posOf(d).length} POs: ${posOf(d).map(p => "#" + docNoLabel(p.poNo, p.registered)).join(", ")}`)).sort(byDate) },
      { key: "d-outside", op: "minus", label: "Their POs dated outside the period", hint: "POs of these demands made before or after the dates", count: posOutside.length,
        items: posOutside.map(x => pRef(x.p, `for Demand #${x.d.demandNo} (${fmtDate(day(x.d.date))})`)).sort(byDate) },
      { key: "d-otherdemand", op: "plus", label: "POs for demands outside the period", hint: "POs dated in the period whose demand is dated before or after it", count: posInForOtherDemands.length,
        items: posInForOtherDemands.map(p => { const d = demandOfPo.get(p.id)!; return pRef(p, `for Demand #${d.demandNo} (${fmtDate(day(d.date))})`); }).sort(byDate) },
      { key: "d-nodemand", op: "plus", label: "POs with no demand", hint: "POs dated in the period not made against any demand on the list", count: posInNoDemand.length,
        items: posInNoDemand.map(p => pRef(p, p.demandId != null || p.demandNo != null ? `Demand #${p.demandNo ?? "?"} isn't on the list` : undefined)).sort(byDate) },
      { key: "d-cancelledpo", op: "plus", label: "Cancelled POs", hint: "POs dated in the period, cancelled on the PO tab — their demands count as having no PO", count: cancelledPosIn.length,
        items: cancelledPosIn.map(p => { const d = demandOfAnyPo.get(p.id); return pRef(p, d ? `for Demand #${d.demandNo}` : undefined); }).sort(byDate) },
      { key: "d-end", op: "equals", label: "POs placed", hint: "", count: poComputed, items: [] },
    ],
    computed: poComputed,
    actual: posIn.length,
    actualLabel: "POs dated in the period",
    balanced: poComputed === posIn.length,
  };

  // ================= PO → GRR =================
  const hasGrr = (p: CheckPo) => grrsOfPo(p).length > 0;
  const withGrr = posIn.filter(hasGrr);
  const cancelledNoGrr = posIn.filter(p => !hasGrr(p) && isCancelledPo(p));
  const pending = posIn.filter(p => !hasGrr(p) && !p.receivedAt && !isCancelledPo(p));
  const receivedNoGrr = posIn.filter(p => !hasGrr(p) && !!p.receivedAt && !isCancelledPo(p));
  const multiGrr = withGrr.filter(p => grrsOfPo(p).length > 1);
  const extraGrrs = multiGrr.reduce((s, p) => s + grrsOfPo(p).length - 1, 0);
  const grrsOfPosIn = withGrr.flatMap(p => grrsOfPo(p).map(g => ({ g, p })));
  const grrsOutside = grrsOfPosIn.filter(x => !inRange(day(x.g.date)));
  const grrsIn = gs.filter(g => inRange(day(g.date)));
  const grrsInForOtherPos = grrsIn.filter(g => { const p = g.poId != null ? poById.get(g.poId) : undefined; return !!p && !inRange(day(p.date)); });
  const grrsInNoPo = grrsIn.filter(g => g.poId == null || !poById.has(g.poId));
  const grrComputed = withGrr.length + extraGrrs - grrsOutside.length + grrsInForOtherPos.length + grrsInNoPo.length;

  const poToGrr: Ledger = {
    title: "PO → GRR",
    lines: [
      { key: "p-placed", op: "start", label: "POs placed", hint: "POs dated in the period", count: posIn.length, items: [] },
      { key: "p-cancelled", op: "minus", label: "Cancelled", hint: "Cancelled on the PO tab — no GRR will come", count: cancelledNoGrr.length, items: cancelledNoGrr.map(p => pRef(p)).sort(byDate) },
      { key: "p-pending", op: "minus", label: "Pending — goods not in", hint: "Not marked received, no GRR", count: pending.length, items: pending.map(p => pRef(p)).sort(byDate) },
      { key: "p-nogrr", op: "minus", label: "Received, no GRR yet", hint: "Marked received on the PO tab, GRR not made", count: receivedNoGrr.length,
        items: receivedNoGrr.map(p => pRef(p, `received ${fmtDate(day(p.receivedAt))}`)).sort(byDate) },
      { key: "p-withgrr", op: "equals", label: "POs with a GRR", hint: "", count: withGrr.length, items: [] },
      { key: "p-extra", op: "plus", label: "Extra GRRs", hint: "POs with more than one GRR — each GRR after the first", count: extraGrrs,
        items: multiGrr.map(p => pRef(p, `${grrsOfPo(p).length} GRRs: ${grrsOfPo(p).map(g => "#" + docNoLabel(g.grnNo, g.registered)).join(", ")}`)).sort(byDate) },
      { key: "p-outside", op: "minus", label: "Their GRRs dated outside the period", hint: "GRRs of these POs made before or after the dates", count: grrsOutside.length,
        items: grrsOutside.map(x => gRef(x.g, `for PO #${docNoLabel(x.p.poNo, x.p.registered)} (${fmtDate(day(x.p.date))})`)).sort(byDate) },
      { key: "p-otherpo", op: "plus", label: "GRRs for POs outside the period", hint: "GRRs dated in the period whose PO is dated before or after it", count: grrsInForOtherPos.length,
        items: grrsInForOtherPos.map(g => { const p = poById.get(g.poId!)!; return gRef(g, `for PO #${docNoLabel(p.poNo, p.registered)} (${fmtDate(day(p.date))})`); }).sort(byDate) },
      { key: "p-nopo", op: "plus", label: "GRRs with no PO", hint: "GRRs dated in the period not made against any PO on the list", count: grrsInNoPo.length,
        items: grrsInNoPo.map(g => gRef(g, g.poId != null ? "its PO isn't on the list" : undefined)).sort(byDate) },
      { key: "p-end", op: "equals", label: "GRRs made", hint: "", count: grrComputed, items: [] },
    ],
    computed: grrComputed,
    actual: grrsIn.length,
    actualLabel: "GRRs dated in the period",
    balanced: grrComputed === grrsIn.length,
  };

  // ================= Needs a look =================
  const issues: CheckIssue[] = [
    { key: "i-cancelled-po", label: "Cancelled demand with a PO", hint: "Cancelled, yet a PO is linked to it (its number typed on a PO)",
      items: demandsIn.filter(d => d.status === "cancelled" && hasPo(d)).map(d => dRef(d, `PO ${posOf(d).map(p => "#" + docNoLabel(p.poNo, p.registered)).join(", ")}`)) },
    { key: "i-missing-demand", label: "PO refers to a demand that isn't on the list", hint: "The demand it names was deleted, or its number was typed wrong",
      items: posIn.filter(p => !demandOfAnyPo.has(p.id) && (p.demandId != null || p.demandNo != null)).map(p => pRef(p, `Demand #${p.demandNo ?? "?"}`)) },
    { key: "i-grr-not-received", label: "PO with a GRR but not marked received", hint: "Has a GRR, yet shows as Pending on the PO tab",
      items: posIn.filter(p => hasGrr(p) && !p.receivedAt).map(p => pRef(p)) },
    { key: "i-missing-po", label: "GRR whose PO isn't on the list", hint: "Its PO was deleted",
      items: grrsIn.filter(g => g.poId != null && !poById.has(g.poId)).map(g => gRef(g)) },
  ].filter(i => i.items.length > 0);

  return {
    from, to, demandToPo, poToGrr, issues,
    tabs: {
      demands: demandsIn.length,
      demandsWithPo: withPo.length,
      demandsNoPo: demandsIn.filter(d => !hasPo(d) && d.status !== "cancelled").length,
      demandsCancelled: demandsIn.filter(d => d.status === "cancelled").length,
      pos: posIn.length,
      posPending: posIn.filter(p => !p.receivedAt && !isCancelledPo(p)).length,
      posReceived: posIn.filter(p => !!p.receivedAt && !isCancelledPo(p)).length,
      posCancelled: cancelledPosIn.length,
      grrs: grrsIn.length,
    },
  };
}

export async function procurementCheck(from: string, to: string): Promise<ProcurementCheck> {
  await ensureProcurementTables();
  const [ds, ps, gs] = await Promise.all([
    db.select({ id: demands.id, demandNo: demands.demandNo, date: demands.date, status: demands.status }).from(demands),
    db.select({ id: purchaseOrders.id, poNo: purchaseOrders.poNo, registered: purchaseOrders.registered, date: purchaseOrders.date,
      demandId: purchaseOrders.demandId, demandNo: purchaseOrders.demandNo, receivedAt: purchaseOrders.receivedAt, status: purchaseOrders.status }).from(purchaseOrders),
    db.select({ id: grns.id, grnNo: grns.grnNo, registered: grns.registered, date: grns.date, poId: grns.poId }).from(grns),
  ]);
  const deleted = await loadDeletedPos(ds, ps);   // a demand whose PO the Activity Log shows deleted
  return reconcile(from, to,
    ds.map(d => ({ ...d, date: day(d.date) })),
    ps.map(p => ({ ...p, date: day(p.date), receivedAt: p.receivedAt ? day(p.receivedAt) : null })),
    gs.map(g => ({ ...g, date: day(g.date) })),
    new Map([...deleted].map(([id, list]) => [id, deletedPoText(list, fmtDate).label])));
}
