"use client";
import Link from "next/link";
import ReportExportControls, { useReportRange, StatChip } from "@/components/ReportExportControls";
import { inReportRange } from "@/lib/report-export";
import { SearchBox, SortBy, type SortOption } from "@/components/ListControls";
import { cmpText } from "@/lib/listTools";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { usePageState } from "@/lib/usePageState";
import { useCanEdit } from "@/components/MeProvider";
import { useColumnFilters } from "@/components/ColumnFilter";
import DescCell from "@/components/procurement/DescCell";
import { parseItems, fmtDate, DEPARTMENTS, type DemandItem } from "@/lib/procurement";

interface Demand {
  id: number; demandNo: number; date: string; requiredBy: string | null;
  demandBy: string | null; department: string | null; preparedBy: string | null;
  approvedBy: string | null; sectionIncharge: string | null; items: string;
  status: string; createdByName: string | null;
  pos?: { id: number; label: string; date?: string; cancelled?: boolean }[];   // the PO(s) made against it (a cancelled one stays listed)
  cancelledAt?: string | null; cancelledBy?: string | null; cancelReason?: string | null;
  deletedPo?: { label: string; detail: string } | null;   // its PO(s) deleted, as traced in the Activity Log
}

const demandNames = (d: { items: string }) => parseItems<DemandItem>(d.items).map(it => it.material || "").filter(s => s.trim());
const blankItem = (n: number): DemandItem => ({ srNo: n, material: "", requiredFor: "", quantity: "", remarks: "" });

// "numDesc" (highest demand number first) is the order the page has always loaded in.
type DemandSort = "numDesc" | "numAsc" | "latest" | "oldest" | "required" | "person" | "dept" | "status";
const DEMAND_SORT_OPTIONS: SortOption<DemandSort>[] = [
  { value: "numDesc", label: "Demand # (highest first)" },
  { value: "numAsc", label: "Demand # (lowest first)" },
  { value: "latest", label: "Latest date" },
  { value: "oldest", label: "Oldest date" },
  { value: "required", label: "Required by (soonest)" },
  { value: "person", label: "Demand by" },
  { value: "dept", label: "Department" },
  { value: "status", label: "Status" },
];
// A PO cancelled on the PO tab doesn't count: the demand is waiting for a PO again (or can be cancelled).
const livePos = (d: Demand) => (d.pos ?? []).filter(p => !p.cancelled);
const hasPo = (d: Demand) => livePos(d).length > 0;
const isCancelled = (d: Demand) => d.status === "cancelled";
const waiting = (d: Demand) => !hasPo(d) && !isCancelled(d);   // no PO and not cancelled: a PO still to make
// Its PO was deleted — shown only when the Activity Log proves it (lib/procurementTrace.ts), else "No PO".
const poDeleted = (d: Demand) => !hasPo(d) && !!d.deletedPo;
const demandNewest = (a: Demand, b: Demand) => b.demandNo - a.demandNo;
const DEMAND_SORTS: Record<DemandSort, (a: Demand, b: Demand) => number> = {
  numDesc: demandNewest,
  numAsc: (a, b) => a.demandNo - b.demandNo,
  latest: (a, b) => (b.date || "").localeCompare(a.date || "") || demandNewest(a, b),
  oldest: (a, b) => (a.date || "").localeCompare(b.date || "") || demandNewest(a, b),
  required: (a, b) => cmpText(a.requiredBy, b.requiredBy) || demandNewest(a, b),
  person: (a, b) => cmpText(a.demandBy, b.demandBy) || demandNewest(a, b),
  dept: (a, b) => cmpText(a.department, b.department) || demandNewest(a, b),
  status: (a, b) => cmpText(a.status, b.status) || demandNewest(a, b),
};

export default function DemandClient({ rows }: { rows: Demand[] }) {
  const router = useRouter();
  const reportRange = useReportRange(rows);
  const datedRows = reportRange.rows;
  const canEdit = useCanEdit("demand");
  const canDelete = useCanEdit("demand.delete");
  const canCancel = useCanEdit("demand.cancel");
  const [cancelling, setCancelling] = useState<Demand | null>(null);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editNo, setEditNo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = usePageState("q", "");
  const [sort, setSort] = usePageState<DemandSort>("sort", "numDesc");
  // No PO = nothing ordered against the demand yet (a cancelled one isn't waiting for a PO); PO made = at
  // least one PO raised from it; Cancelled = marked cancelled on this tab.
  const [poTab, setPoTab] = usePageState<"all" | "nopo" | "po" | "cancelled">("poTab", "all");
  const poCounts = { all: datedRows.length, nopo: datedRows.filter(waiting).length, po: datedRows.filter(hasPo).length, cancelled: datedRows.filter(isCancelled).length };

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [requiredBy, setRequiredBy] = useState("");
  const [demandBy, setDemandBy] = useState("");
  const [department, setDepartment] = useState("");
  const [preparedBy, setPreparedBy] = useState("");
  const [approvedBy, setApprovedBy] = useState("");
  const [items, setItems] = useState<DemandItem[]>([blankItem(1), blankItem(2), blankItem(3)]);

  function resetForm() {
    setEditId(null); setEditNo(null);
    setDate(new Date().toISOString().slice(0, 10));
    setRequiredBy(""); setDemandBy(""); setDepartment(""); setPreparedBy("");
    setApprovedBy(""); setItems([blankItem(1), blankItem(2), blankItem(3)]);
    setErr("");
  }
  function openEdit(d: Demand) {
    setEditId(d.id); setEditNo(d.demandNo);
    setDate((d.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10));
    setRequiredBy((d.requiredBy || "").slice(0, 10));
    setDemandBy(d.demandBy || ""); setDepartment(d.department || "");
    setPreparedBy(d.preparedBy || ""); setApprovedBy(d.approvedBy || "");
    const its = parseItems<DemandItem>(d.items);
    setItems(its.length ? its.map((it, i) => ({ ...blankItem(i + 1), ...it, srNo: i + 1 })) : [blankItem(1)]);
    setErr(""); setOpen(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function setItem(i: number, k: keyof DemandItem, v: string) {
    setItems(list => list.map((it, idx) => idx === i ? { ...it, [k]: v } : it));
  }
  function addRow() { setItems(list => [...list, blankItem(list.length + 1)]); }
  function removeRow(i: number) { setItems(list => list.filter((_, idx) => idx !== i).map((it, idx) => ({ ...it, srNo: idx + 1 }))); }

  async function save() {
    // The controls sit outside a <form>, so `required` alone wouldn't block us.
    if (!demandBy.trim()) { setErr("Please enter the name of the person raising this demand."); return; }
    if (!department) { setErr("Please choose a department."); return; }
    setBusy(true); setErr("");
    try {
      const clean = items.filter(it => it.material.trim());
      const res = await fetch(editId ? `/api/procurement/demands/${editId}` : "/api/procurement/demands", {
        method: editId ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, requiredBy, demandBy, department, preparedBy, approvedBy, items: clean }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Save failed"); }
      setOpen(false); resetForm(); router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  }

  async function restore(d: Demand) {
    if (!confirm(`Restore Demand #${d.demandNo}? It goes back to open and can be picked on a new PO.`)) return;
    const r = await fetch(`/api/procurement/demands/${d.id}/cancel`, { method: "DELETE" });
    if (!r.ok) { const j = await r.json().catch(() => ({})); alert(j.error || "Couldn't restore it."); return; }
    router.refresh();
  }

  async function del(d: Demand) {
    if (!confirm(`Delete Demand #${d.demandNo}? It moves to the Archive and can be restored from there.`)) return;
    const res = await fetch(`/api/procurement/demands/${d.id}`, { method: "DELETE" });
    if (res.ok) router.refresh(); else alert("Delete failed");
  }

  // Search across number, people, department and every line item (material,
  // required-for, remarks).
  const listed = useMemo(() => {
    const s = q.trim().toLowerCase();
    const inTab = datedRows.filter(d => poTab === "all" ? true : poTab === "nopo" ? waiting(d) : poTab === "po" ? hasPo(d) : isCancelled(d));
    const found = !s ? inTab : inTab.filter(d => {
      const items = parseItems<DemandItem>(d.items);
      const hay = [
        `#${d.demandNo}`, String(d.demandNo), ...(d.pos ?? []).map(p => `#${p.label}`), d.demandBy, d.department, d.preparedBy, d.approvedBy, d.cancelReason,
        ...items.flatMap(it => [it.material, it.requiredFor, it.remarks]),
      ].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(s);
    });
    return [...found].sort(DEMAND_SORTS[sort]);
  }, [datedRows, q, sort, poTab]);

  // Green ▼ column filters (as the Tracker Sale Report): a tick list where values repeat, a search where they don't.
  const cf = useColumnFilters(listed, {
    demandNo: { label: "Demand #", kind: "search", get: d => `#${d.demandNo}` },
    pos: { label: "POs", kind: "list", get: d => String(d.pos?.length ?? 0) },
    date: { label: "Date", kind: "search", get: d => fmtDate(d.date) },
    requiredBy: { label: "Required by", kind: "search", get: d => fmtDate(d.requiredBy) },
    demandBy: { label: "Demand by", kind: "list", get: d => d.demandBy },
    department: { label: "Department", kind: "list", get: d => d.department },
    desc: { label: "Description", kind: "search", get: d => demandNames(d) },
    status: { label: "Status", kind: "list", get: d => d.status ? d.status[0].toUpperCase() + d.status.slice(1) : "" },
    po: { label: "PO", kind: "search", get: d => [...(d.pos ?? []).map(p => `#${p.label}${p.cancelled ? " cancelled" : ""}`), ...(hasPo(d) || d.status === "cancelled" ? [] : [poDeleted(d) ? d.deletedPo!.label : "No PO"])] },
  });
  const shown = cf.rows;

  return (
    <div className="fade-up">
      <ReportExportControls range={reportRange} filename="demand-register" sheet={{sheetName:"Demands", title:"MATERIAL DEMAND REGISTER", headers:["Material","Demand #","Date","Required by","Requested by","Department","Required for","Quantity","Remarks","Status","PO #","POs"], colWidths:[34,12,14,14,22,22,24,12,30,14,16,8], rows:shown.flatMap(d=>{const lines=parseItems<DemandItem>(d.items);return (lines.length?lines:[blankItem(1)]).map(it=>[it.material,d.demandNo,fmtDate(d.date),fmtDate(d.requiredBy),d.demandBy,d.department,it.requiredFor,it.quantity,it.remarks,d.status==="cancelled"?`Cancelled ${fmtDate(d.cancelledAt)}${d.cancelReason?" — "+d.cancelReason:""}`:d.status,[(d.pos??[]).map(p=>p.label+(p.cancelled?" (cancelled)":"")).join(", "),hasPo(d)||d.status==="cancelled"?"":poDeleted(d)?`${d.deletedPo!.label} — ${d.deletedPo!.detail}`:"No PO"].filter(Boolean).join(" · "),livePos(d).length]);})}} chips={<StatChip label="Demands" value={shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`} />} search={<SearchBox width={270} value={q} onChange={setQ} placeholder="🔍  Search number, person, item…" />} sort={<SortBy options={DEMAND_SORT_OPTIONS} value={sort} onChange={setSort} minWidth={170} />} actions={canEdit ? <button onClick={() => { resetForm(); setOpen(o => !o); }} className="btn btn-primary">{open ? "✕ Close" : "＋ New Demand"}</button> : null} />

      <div className="tabs no-print" role="tablist" aria-label="Purchase order" style={{ marginBottom: 10 }}>
        {([["all", "All"], ["nopo", "No PO"], ["po", "PO made"], ["cancelled", "Cancelled"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={poTab === k} className={`tab${poTab === k ? " active" : ""}`} onClick={() => setPoTab(k)}
            title={k === "nopo" ? "No purchase order made against these demands yet" : k === "po" ? "At least one PO made against the demand" : k === "cancelled" ? "Demands that were cancelled" : "Every demand"}>
            {label} <span style={{ opacity: 0.8 }}>{poCounts[k]}</span>
          </button>
        ))}
      </div>

      {open && canEdit && (
        <div className="card no-print" style={{ marginBottom: 18, padding: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>{editId ? `✏️ Edit Demand #${editNo}` : "＋ New Demand"}</div>
          {err && <div style={{ color: "#7C1F1F", fontSize: 13, marginBottom: 10 }}>{err}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 14 }}>
            <Field label="Date"><input type="date" value={date} onChange={e => setDate(e.target.value)} className="auth-input" /></Field>
            <Field label="Required by (arrange by)"><input type="date" value={requiredBy} onChange={e => setRequiredBy(e.target.value)} className="auth-input" /></Field>
            <Field label="Demand by (person's name) *">
              <input value={demandBy} onChange={e => setDemandBy(e.target.value)} className="auth-input"
                required placeholder="e.g. Waqar Ahmed" />
            </Field>
            <Field label="Department *">
              <select value={department} onChange={e => setDepartment(e.target.value)} className="auth-input" required>
                <option value="">— Select department —</option>
                {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </Field>
          </div>

          <ItemsGrid items={items} setItem={setItem} addRow={addRow} removeRow={removeRow} />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, margin: "14px 0" }}>
            <Field label="Approved by"><input value={approvedBy} onChange={e => setApprovedBy(e.target.value)} className="auth-input" /></Field>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={save} disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save Demand"}</button>
            <button onClick={() => setOpen(false)} className="btn">Cancel</button>
          </div>
        </div>
      )}

      {cf.chips}
      {cf.modal}
      <div className="card fit-card fit-wide">
        <table>
          {/* Demand #, POs, Date, Required by, Demand by, Department, Description, Items, Status, PO, Actions */}
          <colgroup>{[6.5, 5, 7.5, 7.5, 10, 10, 18, 4.5, 10, 9, 12].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
          <thead>
            <tr>
              <th>Demand # {cf.head("demandNo")}</th><th title="How many POs were made against the demand">POs {cf.head("pos")}</th><th>Date {cf.head("date")}</th><th>Required by {cf.head("requiredBy")}</th><th>Demand by {cf.head("demandBy")}</th>
              <th>Department {cf.head("department")}</th><th>Description {cf.head("desc")}</th><th className="num">Items</th><th>Status {cf.head("status")}</th><th>PO {cf.head("po")}</th><th className="no-print" style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={11} style={{ textAlign: "center", padding: 24, color: "var(--text3)" }}>{cf.active ? "No demands match the column filters." : q.trim() ? "No demands match your search." : poTab === "nopo" ? "Every demand here has a PO." : poTab === "po" ? "No PO made against a demand yet." : poTab === "cancelled" ? "No cancelled demands." : "No demands yet."}</td></tr>
            ) : shown.map(d => (
              <tr
                key={d.id}
                onClick={() => router.push(`/procurement/demand/${d.id}`)}
                style={{ cursor: "pointer" }}
                title="Tap to view / print this demand"
              >
                <td style={{ fontWeight: 700, color: "var(--brand)" }}>#{d.demandNo}</td>
                <td><CountCell n={livePos(d).length} /></td>
                <td>{fmtDate(d.date)}</td>
                <td>{fmtDate(d.requiredBy)}</td>
                <td>{d.demandBy || "—"}</td>
                <td>{d.department || "—"}</td>
                <DescCell names={demandNames(d)} />
                <td className="num">{parseItems<DemandItem>(d.items).length}</td>
                <td onClick={e => e.stopPropagation()}><StatusCell d={d} canCancel={canCancel} onCancel={() => setCancelling(d)} onRestore={() => restore(d)} /></td>
                <td onClick={e => e.stopPropagation()}>{isCancelled(d) && !(d.pos ?? []).length ? <span style={{ color: "var(--text3)" }}>—</span> : <PoCell pos={d.pos ?? []} range={reportRange} deleted={poDeleted(d) ? d.deletedPo! : null} demandCancelled={isCancelled(d)} />}</td>
                {/* stopPropagation so Edit/Delete don’t also fire the row’s
                    navigation on the way to their own click handler. */}
                <td className="no-print" style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                  <Link href={`/procurement/demand/${d.id}`} className="btn btn-xs" style={{ marginRight: 4 }}>View</Link>
                  {canEdit && <button onClick={() => openEdit(d)} className="btn btn-xs" style={{ marginRight: 4 }}>Edit</button>}
                  {canDelete && <button onClick={() => del(d)} className="btn btn-xs" style={{ color: "#A32D2D" }}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cancelling && <CancelDemand d={cancelling} onClose={() => setCancelling(null)} onSaved={() => { setCancelling(null); router.refresh(); }} />}
    </div>
  );
}

// The status as a button, like Mark received on the PO tab: an open demand with no PO → "Open · Cancel".
// Once cancelled, a red pill with the date (the reason in its tooltip and underneath); clicking it restores
// the demand. A demand with a PO, or a closed one, shows its plain status.
function StatusCell({ d, canCancel, onCancel, onRestore }: { d: Demand; canCancel: boolean; onCancel: () => void; onRestore: () => void }) {
  const pill: React.CSSProperties = { padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", border: "1.5px solid" };
  if (d.status === "cancelled") {
    const label = `✕ Cancelled${d.cancelledAt ? " " + fmtDate(d.cancelledAt) : ""}`;
    const tip = [d.cancelledBy ? `Cancelled by ${d.cancelledBy}` : "", d.cancelReason ? `Reason: ${d.cancelReason}` : ""].filter(Boolean).join(" · ");
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
        {canCancel
          ? <button type="button" onClick={onRestore} title={`${tip ? tip + ". " : ""}Click to restore it.`}
              style={{ ...pill, cursor: "pointer", background: "#fde8e8", color: "#B91C1C", borderColor: "#B91C1C" }}>{label}</button>
          : <span title={tip || undefined} style={{ ...pill, background: "#fde8e8", color: "#B91C1C", borderColor: "transparent" }}>{label}</span>}
        {d.cancelReason && <span style={{ fontSize: 10.5, color: "var(--text3)", paddingLeft: 4, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={d.cancelReason}>{d.cancelReason}</span>}
      </div>
    );
  }
  if (d.status === "open" && !livePos(d).length && canCancel) {
    return <button type="button" onClick={onCancel} title="Nothing will be ordered against this demand — mark it cancelled"
      style={{ ...pill, cursor: "pointer", background: "#e0f2fe", color: "#185FA5", borderColor: "#185FA5" }}>Open · Cancel</button>;
  }
  return <StatusBadge status={d.status} />;
}

function CancelDemand({ d, onClose, onSaved }: { d: Demand; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save() {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/procurement/demands/${d.id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't cancel it.");
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't cancel it."); setBusy(false); }
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={`Cancel Demand #${d.demandNo}`} onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "min(420px, 100%)", padding: 18 }}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Cancel Demand #{d.demandNo}</div>
        <div style={{ fontSize: 12.5, color: "var(--text2)", marginBottom: 12 }}>{[d.demandBy, d.department].filter(Boolean).join(" · ")}{d.date ? ` · ${fmtDate(d.date)}` : ""}</div>
        <label><span className="auth-field-label">Reason (optional)</span>
          <input className="auth-input" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder="e.g. no longer needed, bought from stock" autoFocus
            onKeyDown={e => { if (e.key === "Enter" && !busy) save(); }} />
        </label>
        {err && <div style={{ color: "#B91C1C", fontSize: 13, marginTop: 8 }}>{err}</div>}
        <p style={{ fontSize: 12, color: "var(--text3)", margin: "8px 0 0" }}>It moves to the Cancelled tab and can&apos;t be picked on a new PO. You can restore it later.</p>
        <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose} disabled={busy}>Keep it</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Cancelling…" : "Cancel demand"}</button>
        </div>
      </div>
    </div>
  );
}

function ItemsGrid({ items, setItem, addRow, removeRow }: {
  items: DemandItem[]; setItem: (i: number, k: keyof DemandItem, v: string) => void; addRow: () => void; removeRow: (i: number) => void;
}) {
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", marginBottom: 6 }}>ITEMS</div>
      <div style={{ overflow: "auto" }}>
        <table style={{ width: "100%" }}>
          <thead>
            <tr>
              <th style={{ width: 44 }}>Sr.</th><th>Material required</th><th>Required for</th>
              <th style={{ width: 110 }}>Quantity</th><th>Remarks</th><th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td style={{ textAlign: "center", color: "var(--text3)" }}>{it.srNo}</td>
                <td><input value={it.material} onChange={e => setItem(i, "material", e.target.value)} className="auth-input" style={cellInput} /></td>
                <td><input value={it.requiredFor} onChange={e => setItem(i, "requiredFor", e.target.value)} className="auth-input" style={cellInput} /></td>
                <td><input value={it.quantity} onChange={e => setItem(i, "quantity", e.target.value)} className="auth-input" style={cellInput} /></td>
                <td><input value={it.remarks} onChange={e => setItem(i, "remarks", e.target.value)} className="auth-input" style={cellInput} /></td>
                <td style={{ textAlign: "center" }}>
                  <button onClick={() => removeRow(i)} title="Remove row" style={{ background: "none", border: "none", color: "#A32D2D", cursor: "pointer", fontSize: 16 }}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button onClick={addRow} className="btn btn-sm" style={{ marginTop: 8 }}>＋ Add row</button>
    </div>
  );
}

// How many POs were made against it. One is the norm and shows plain; two or more stand out in green
// ("2 POs") so they're easy to spot; none shows a grey 0.
function CountCell({ n }: { n: number }) {
  if (n >= 2) return <span title={`${n} POs made against it`} style={{ padding: "2px 9px", borderRadius: 999, background: "#dcf5dc", color: "#15803D", border: "1.5px solid #15803D", fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>{n} POs</span>;
  return <span style={{ color: n ? "var(--text2)" : "var(--text3)", fontWeight: 600 }}>{n}</span>;
}

// A date shown under a PO / GRR number when it falls outside the From / To picked above the list — the
// document belongs to this row but isn't counted in the other tab for these dates.
function OutsideDate({ date, range }: { date?: string; range: { from: string; to: string } }) {
  if (!date || inReportRange(date, range.from, range.to)) return null;
  return <div title="Outside the dates picked" style={{ fontSize: 10.5, fontWeight: 700, color: "#B45309", whiteSpace: "nowrap" }}>{fmtDate(date)}</div>;
}

// The PO(s) made against a demand, each opening its PO (its date under it when outside the dates picked);
// or a red "No PO" while there is none — "PO #10123 deleted" when the Activity Log proves its PO was deleted.
// A demand's PO(s) — green; a cancelled one struck through in red. With no live PO: "No PO" (or its proved deleted PO),
// unless the demand itself is cancelled.
function PoCell({ pos, range, deleted, demandCancelled }: { pos: { id: number; label: string; date?: string; cancelled?: boolean }[]; range: { from: string; to: string }; deleted: { label: string; detail: string } | null; demandCancelled: boolean }) {
  const pill: React.CSSProperties = { padding: "2px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" };
  const missing = pos.some(p => !p.cancelled) || demandCancelled ? null
    : deleted ? <span title={deleted.detail} style={{ ...pill, background: "#ffedd5", color: "#9A3412", cursor: "help" }}>{deleted.label}</span>
    : <span style={{ ...pill, background: "#fde8e8", color: "#B91C1C" }}>No PO</span>;
  if (!pos.length) return missing;
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      {pos.map(p => (
        <span key={p.id}>
          <Link href={`/procurement/po/${p.id}`} style={{ color: p.cancelled ? "#B91C1C" : "#15803D", fontWeight: 700, textDecoration: p.cancelled ? "line-through" : "none", whiteSpace: "nowrap" }}
            title={p.cancelled ? "This PO was cancelled — open it" : "Open this PO"}>#{p.label}</Link>
          {p.cancelled && <span style={{ fontSize: 10.5, fontWeight: 700, color: "#B91C1C", marginLeft: 3 }}>cancelled</span>}
          <OutsideDate date={p.date} range={range} />
        </span>
      ))}
      {missing}
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label><span className="auth-field-label">{label}</span>{children}</label>;
}
function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { fg: string; bg: string }> = {
    open: { fg: "#185FA5", bg: "#e0f2fe" },
    ordered: { fg: "#15803D", bg: "#dcf5dc" },
    closed: { fg: "#475569", bg: "#e2e8f0" },
    cancelled: { fg: "#B91C1C", bg: "#fde8e8" },
  };
  const c = map[status] || map.open;
  return <span style={{ padding: "2px 10px", borderRadius: 999, background: c.bg, color: c.fg, fontSize: 11, fontWeight: 700, textTransform: "capitalize" }}>{status}</span>;
}
const cellInput: React.CSSProperties = { width: "100%", minWidth: 90 };
