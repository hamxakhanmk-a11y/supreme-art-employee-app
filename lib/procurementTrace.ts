// Tracing a demand's deleted PO from the Activity Log, so "PO deleted" is shown only when it can be proved.
//
// A demand is marked Ordered when a PO is made from it, and the log keeps "created PO #10123 … (from Demand
// #5002)". If that demand now has no PO linked to it, the PO made from it was deleted — but only claimed when:
//   - the log has a PO made from that demand, and
//   - that PO number is no longer on the PO list, or the log has it deleted after it was made (the number
//     may since have gone to another PO).
// A PO deleted since 3 Dec 2026 is logged "deleted PO #10123 (Supplier) — made from Demand #5002 …", which
// adds who deleted it and when; older deletions were logged by the PO's internal id only, so for those the
// trace shows when it was made and that it's gone. Anything that can't be proved stays "No PO".
import { inArray } from "drizzle-orm";
import { db } from "./db";
import { activityLog } from "./schema";
import { posByDemand, docNoLabel } from "./procurement";

export type DeletedPo = { po: string; madeOn: string; madeBy: string; deletedOn?: string; deletedBy?: string };
export type TraceDemand = { id: number; demandNo: number; status: string };
export type TracePo = { poNo: number; registered: boolean | null; demandId: number | null; demandNo: number | null };
export type TraceLog = { action: string; summary: string; userName: string; at: string };   // at: Karachi yyyy-mm-dd

const CREATE = /created PO #(\d+)(u?)\b.*\(from Demand #(\d+)\)/;
const DELETE = /deleted PO #(\d+)(u?)\b/;
const DELETE_FOR = /made from Demand #(\d+)/;

/** Demand id → its deleted PO(s), proved from the log. Pure: the loader below feeds it. */
export function traceDeletedPos(ds: TraceDemand[], ps: TracePo[], log: TraceLog[]): Map<number, DeletedPo[]> {
  const out = new Map<number, DeletedPo[]>();
  const linked = posByDemand(ds, ps);
  const candidates = ds.filter(d => d.status === "ordered" && !(linked.get(d.id)?.length));
  if (!candidates.length) return out;

  // A log's PO number carries "u" for an unregistered PO only since 3 Dec 2026; before, it was the bare number.
  const made = log.filter(l => l.action === "po.create").flatMap(l => {
    const m = CREATE.exec(l.summary);
    return m ? [{ no: Number(m[1]), u: m[2] === "u", demandNo: Number(m[3]), at: l.at, by: l.userName }] : [];
  });
  const deleted = log.filter(l => l.action === "po.delete").flatMap(l => {
    const m = DELETE.exec(l.summary);
    if (!m) return [];
    const f = DELETE_FOR.exec(l.summary);
    return [{ no: Number(m[1]), u: m[2] === "u", demandNo: f ? Number(f[1]) : null, at: l.at, by: l.userName }];
  });
  const onList = (no: number, u: boolean) => ps.some(p => p.poNo === no && (!u || p.registered === false));

  for (const d of candidates) {
    const proved: DeletedPo[] = [];
    for (const c of made.filter(x => x.demandNo === d.demandNo)) {
      const del = deleted.find(x => x.no === c.no && (!x.u || !c.u || x.u === c.u) && x.at >= c.at && (x.demandNo == null || x.demandNo === d.demandNo));
      if (!del && onList(c.no, c.u)) continue;   // its number is still on the list and no deletion logged: can't prove it
      proved.push({ po: `#${docNoLabel(c.no, c.u ? false : del?.u ? false : null)}`, madeOn: c.at, madeBy: c.by, ...(del ? { deletedOn: del.at, deletedBy: del.by } : {}) });
    }
    if (proved.length) out.set(d.id, proved);
  }
  return out;
}

/** The trace for these demands and POs, reading the PO entries of the Activity Log only when one is needed. */
export async function loadDeletedPos(ds: TraceDemand[], ps: TracePo[]): Promise<Map<number, DeletedPo[]>> {
  const linked = posByDemand(ds, ps);
  if (!ds.some(d => d.status === "ordered" && !(linked.get(d.id)?.length))) return new Map();
  const rows = await db.select({ action: activityLog.action, summary: activityLog.summary, userName: activityLog.userName, createdAt: activityLog.createdAt })
    .from(activityLog).where(inArray(activityLog.action, ["po.create", "po.delete"]));
  const karachiDay = (t: Date) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  return traceDeletedPos(ds, ps, rows.map(r => ({ action: r.action, summary: r.summary, userName: r.userName, at: karachiDay(r.createdAt) })));
}

/** One line for a deleted PO: "PO #10123 deleted", and the trace behind it. */
export function deletedPoText(list: DeletedPo[], fmt: (iso: string) => string): { label: string; detail: string } {
  const label = list.map(x => `PO ${x.po}`).join(", ") + " deleted";
  const detail = list.map(x => `PO ${x.po} was made from this demand on ${fmt(x.madeOn)} by ${x.madeBy}`
    + (x.deletedOn ? ` and deleted on ${fmt(x.deletedOn)} by ${x.deletedBy}` : " and is no longer on the PO list")).join(". ") + ".";
  return { label, detail };
}
