// The procurement Archive: deleting a demand, PO or GRR moves it here instead of erasing it.
//
// Each move is ONE statement (DELETE … RETURNING feeding the INSERT), so a document is never lost between
// the two: it is either still on its list or in the archive. The row is kept whole as JSON (to_jsonb, the
// table's own column names), so a restore puts back exactly what was there, with its original id — the PO's
// GRRs deleted with it ride along in `children` and come back with it. Only the Super Admin deletes an
// archived document for good (app/api/procurement/archive/[id]).
import { sql, and, eq } from "drizzle-orm";
import { db } from "./db";
import { demands, purchaseOrders, grns } from "./schema";
import { docNoLabel, recomputePoStatus } from "./procurement";

export type ArchiveKind = "demand" | "po" | "grn";
export const ARCHIVE_KINDS: ArchiveKind[] = ["demand", "po", "grn"];
export const KIND_LABEL: Record<ArchiveKind, string> = { demand: "Demand", po: "PO", grn: "GRR" };

type Who = { id: number; name: string };
type Json = Record<string, unknown>;
export type ArchiveRow = { id: number; kind: ArchiveKind; docId: number; data: Json; children: Json[]; deletedAt: string; deletedBy: string };

const rowsOf = (r: unknown): Json[] => ((r as { rows?: Json[] }).rows ?? []);

/** Move a demand to the archive. False when it wasn't there. */
export async function archiveDemand(id: number, who: Who): Promise<boolean> {
  const r = await db.execute(sql`
    WITH d AS (DELETE FROM demands WHERE id = ${id} RETURNING *)
    INSERT INTO procurement_archive (kind, doc_id, data, deleted_by, deleted_by_user_id)
    SELECT 'demand', d.id, to_jsonb(d), ${who.name}, ${who.id} FROM d RETURNING id`);
  return rowsOf(r).length > 0;
}

/** Move a PO to the archive, with every GRR made against it (the caller decides whether that's allowed). */
export async function archivePo(id: number, who: Who): Promise<boolean> {
  const r = await db.execute(sql`
    WITH g AS (DELETE FROM grns WHERE po_id = ${id} RETURNING *),
         p AS (DELETE FROM purchase_orders WHERE id = ${id} RETURNING *)
    INSERT INTO procurement_archive (kind, doc_id, data, children, deleted_by, deleted_by_user_id)
    SELECT 'po', p.id, to_jsonb(p), (SELECT COALESCE(jsonb_agg(to_jsonb(g) ORDER BY g.id), '[]'::jsonb) FROM g), ${who.name}, ${who.id}
    FROM p RETURNING id`);
  return rowsOf(r).length > 0;
}

/** Move a GRR to the archive. */
export async function archiveGrn(id: number, who: Who): Promise<boolean> {
  const r = await db.execute(sql`
    WITH g AS (DELETE FROM grns WHERE id = ${id} RETURNING *)
    INSERT INTO procurement_archive (kind, doc_id, data, deleted_by, deleted_by_user_id)
    SELECT 'grn', g.id, to_jsonb(g), ${who.name}, ${who.id} FROM g RETURNING id`);
  return rowsOf(r).length > 0;
}

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
/** "Demand #5002", "PO #10123u", "GRR #15001". */
export function archiveLabel(kind: ArchiveKind, data: Json): string {
  if (kind === "demand") return `Demand #${data.demand_no ?? "?"}`;
  if (kind === "po") return `PO #${docNoLabel(num(data.po_no), data.registered as boolean | null)}`;
  return `GRR #${docNoLabel(num(data.grn_no), data.registered as boolean | null)}`;
}

export async function listArchive(): Promise<ArchiveRow[]> {
  const r = await db.execute(sql`
    SELECT id, kind, doc_id, data, children, to_char(deleted_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS deleted_at, deleted_by
    FROM procurement_archive ORDER BY deleted_at DESC, id DESC`);
  return rowsOf(r).map(x => ({
    id: Number(x.id), kind: x.kind as ArchiveKind, docId: Number(x.doc_id),
    data: (typeof x.data === "string" ? JSON.parse(x.data) : x.data) as Json,
    children: (typeof x.children === "string" ? JSON.parse(x.children) : x.children ?? []) as Json[],
    deletedAt: String(x.deleted_at), deletedBy: String(x.deleted_by),
  }));
}

export async function getArchived(id: number): Promise<ArchiveRow | null> {
  return (await listArchive()).find(a => a.id === id) ?? null;
}

/** When the archive went live: deletions before then were erased, and only their Activity Log line is left. */
export async function archiveSince(): Promise<string | null> {
  const r = await db.execute(sql`SELECT to_char(applied_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS at FROM procurement_migrations WHERE key = 'archive_v1'`);
  return (rowsOf(r)[0]?.at as string) ?? null;
}

/**
 * Put an archived document back on its list. Refused (with the reason) when its number has since gone to
 * another document, or — for a GRR — when its PO isn't on the list; nothing changes then.
 */
export async function restoreArchived(a: ArchiveRow): Promise<{ ok: true; label: string; note: string } | { ok: false; error: string }> {
  const d = a.data;
  const label = archiveLabel(a.kind, d);

  if (a.kind === "demand") {
    const [taken] = await db.select({ id: demands.id }).from(demands).where(eq(demands.demandNo, Number(d.demand_no))).limit(1);
    if (taken) return { ok: false, error: `${label} is now the number of another demand, so this one can't come back under it.` };
    await db.execute(sql`
      WITH a AS (DELETE FROM procurement_archive WHERE id = ${a.id} RETURNING data)
      INSERT INTO demands SELECT (jsonb_populate_record(NULL::demands, a.data)).* FROM a`);
    return { ok: true, label, note: "" };
  }

  if (a.kind === "po") {
    const reg = d.registered as boolean | null;
    const [taken] = await db.select({ id: purchaseOrders.id }).from(purchaseOrders)
      .where(and(eq(purchaseOrders.poNo, Number(d.po_no)), reg == null ? sql`${purchaseOrders.registered} IS NULL` : eq(purchaseOrders.registered, reg))).limit(1);
    if (taken) return { ok: false, error: `${label} is now the number of another PO, so this one can't come back under it.` };
    for (const g of a.children) {
      const greg = g.registered as boolean | null;
      const [gt] = await db.select({ id: grns.id }).from(grns)
        .where(and(eq(grns.grnNo, Number(g.grn_no)), greg == null ? sql`${grns.registered} IS NULL` : eq(grns.registered, greg))).limit(1);
      if (gt) return { ok: false, error: `Its ${archiveLabel("grn", g)} is now the number of another GRR, so the PO can't come back with it.` };
    }
    // A PO made from a demand that has since been cancelled would break the chain: restore the demand first.
    const demandId = num(d.demand_id);
    const [dm] = demandId ? await db.select({ status: demands.status, demandNo: demands.demandNo }).from(demands).where(eq(demands.id, demandId)) : [];
    if (dm?.status === "cancelled" && d.status !== "cancelled") return { ok: false, error: `Demand #${dm.demandNo} it was made from is cancelled now. Put the demand back to Open first.` };
    await db.execute(sql`
      WITH a AS (DELETE FROM procurement_archive WHERE id = ${a.id} RETURNING data, children),
           p AS (INSERT INTO purchase_orders SELECT (jsonb_populate_record(NULL::purchase_orders, a.data)).* FROM a RETURNING id)
      INSERT INTO grns SELECT (jsonb_populate_record(NULL::grns, c.value)).* FROM a, jsonb_array_elements(a.children) c`);
    // Its demand is ordered again (deleting the PO had put it back to Open).
    const live = d.status !== "cancelled";
    if (live && dm && dm.status === "open") await db.update(demands).set({ status: "ordered" }).where(eq(demands.id, demandId!));
    await recomputePoStatus(a.docId);
    const n = a.children.length;
    return { ok: true, label, note: [n ? `with its ${n === 1 ? "GRR" : `${n} GRRs`}` : "", live && dm && dm.status === "open" ? `Demand #${dm.demandNo} is ordered again` : ""].filter(Boolean).join("; ") };
  }

  // GRR
  const reg = d.registered as boolean | null;
  const [taken] = await db.select({ id: grns.id }).from(grns)
    .where(and(eq(grns.grnNo, Number(d.grn_no)), reg == null ? sql`${grns.registered} IS NULL` : eq(grns.registered, reg))).limit(1);
  if (taken) return { ok: false, error: `${label} is now the number of another GRR, so this one can't come back under it.` };
  const poId = num(d.po_id);
  if (poId) {
    const [po] = await db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.id, poId));
    if (!po) return { ok: false, error: `Its PO #${docNoLabel(num(d.po_no), reg)} isn't on the PO list. Restore the PO from the Archive first.` };
  }
  await db.execute(sql`
    WITH a AS (DELETE FROM procurement_archive WHERE id = ${a.id} RETURNING data)
    INSERT INTO grns SELECT (jsonb_populate_record(NULL::grns, a.data)).* FROM a`);
  await recomputePoStatus(poId);
  return { ok: true, label, note: "" };
}

/** Delete an archived document for good. */
export async function purgeArchived(id: number): Promise<boolean> {
  const r = await db.execute(sql`DELETE FROM procurement_archive WHERE id = ${id} RETURNING id`);
  return rowsOf(r).length > 0;
}

