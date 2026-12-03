import { and, gte, inArray, lt, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLog } from "@/lib/schema";
import { requireAnyModule, grantsOf } from "@/lib/pageGuard";
import { getSession } from "@/lib/auth";
import { ensureProcurementTables, parseItems, docNoLabel, fmtDate, type DemandItem, type PoItem, type GrnItem } from "@/lib/procurement";
import { listArchive, archiveSince, archiveLabel, KIND_LABEL, type ArchiveKind } from "@/lib/procurementArchive";
import type { ModuleKey } from "@/lib/permissions";
import ArchiveClient, { type ArchiveItem, type PastDeletion } from "./ArchiveClient";

export const dynamic = "force-dynamic";

// The log of deletions made before the Archive existed starts here (they were erased, only the log line is left).
const PAST_FROM = "2026-07-01";

const karachi = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
  return p.replace(",", "");
};
const karachiDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export default async function ArchivePage() {
  // Whoever may delete a kind of document sees it here and may restore it; only the Super Admin deletes for good.
  await requireAnyModule(["demand.delete", "po.delete", "grn.delete"]);
  const user = await getSession();
  const grants = await grantsOf();
  await ensureProcurementTables();
  const kinds = (["demand", "po", "grn"] as ArchiveKind[]).filter(k => grants.see(`${k}.delete` as ModuleKey));
  const canRestore = Object.fromEntries(kinds.map(k => [k, grants.edit(`${k}.delete` as ModuleKey)])) as Record<ArchiveKind, boolean>;

  const [archived, since] = await Promise.all([listArchive(), archiveSince()]);
  const items: ArchiveItem[] = archived.filter(a => kinds.includes(a.kind)).map(a => {
    const d = a.data;
    const date = s(d.date).slice(0, 10);
    let details = "", lines: string[] = [];
    if (a.kind === "demand") {
      details = [s(d.demand_by), s(d.department)].filter(Boolean).join(" · ");
      lines = parseItems<DemandItem>(s(d.items)).filter(it => s(it.material)).map(it => it.quantity ? `${it.material} (${it.quantity})` : it.material);
    } else if (a.kind === "po") {
      details = [s(d.supplier_name), num(d.demand_no) != null ? `from Demand #${d.demand_no}` : "",
        a.children.length ? `with ${a.children.map(g => archiveLabel("grn", g)).join(", ")}` : ""].filter(Boolean).join(" · ");
      lines = parseItems<PoItem>(s(d.items)).map(it => [it.description || it.item || "", [it.quantity, it.uom].filter(Boolean).join(" ")].filter(Boolean).join(" — ")).filter(Boolean);
    } else {
      details = [num(d.po_no) != null ? `for PO #${docNoLabel(num(d.po_no), d.registered as boolean | null)}` : "No PO",
        s(d.gate_pass_no) ? `Gate pass ${s(d.gate_pass_no)}` : "", s(d.inv_no) ? `Inv ${s(d.inv_no)}` : "Invoice pending"].filter(Boolean).join(" · ");
      lines = parseItems<GrnItem>(s(d.items)).filter(it => s(it.item)).map(it => it.quantity ? `${it.item} (${it.quantity})` : it.item);
    }
    const at = new Date(a.deletedAt + "Z");
    return { id: a.id, kind: a.kind, label: archiveLabel(a.kind, d), date, dateText: fmtDate(date), details, lines,
      deletedOn: karachi(at), deletedDay: karachiDay(at), deletedBy: a.deletedBy };
  });

  // Deleted before the Archive went live: the document is gone; the Activity Log line is what is left of it.
  const actions = kinds.map(k => `${k}.delete`);
  const sinceAt = since ? new Date(since + "Z") : new Date();
  const log = actions.length ? await db.select().from(activityLog)
    .where(and(inArray(activityLog.action, actions), gte(activityLog.createdAt, new Date(`${PAST_FROM}T00:00:00+05:00`)), lt(activityLog.createdAt, sinceAt)))
    .orderBy(desc(activityLog.createdAt)) : [];
  const past: PastDeletion[] = log.map(l => ({
    id: l.id, kind: l.action.split(".")[0] as ArchiveKind, what: l.summary, by: l.userName,
    deletedOn: karachi(new Date(l.createdAt)), deletedDay: karachiDay(new Date(l.createdAt)),
  }));

  return <ArchiveClient items={items} past={past} kinds={kinds} canRestore={canRestore} canPurge={user?.role === "superadmin"}
    kindLabel={KIND_LABEL} pastFrom={fmtDate(PAST_FROM)} pastTo={since ? fmtDate(karachiDay(sinceAt)) : "today"} />;
}
