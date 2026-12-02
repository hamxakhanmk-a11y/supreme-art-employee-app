"use client";
import Link from "next/link";
import ReportExportControls, { useReportRange, StatChip } from "@/components/ReportExportControls";
import { SearchBox, SortBy, type SortOption } from "@/components/ListControls";
import { cmpText } from "@/lib/listTools";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { usePageState } from "@/lib/usePageState";
import { useCanEdit } from "@/components/MeProvider";
import { parseItems, fmtDate, DEPARTMENTS, type DemandItem } from "@/lib/procurement";

interface Demand {
  id: number; demandNo: number; date: string; requiredBy: string | null;
  demandBy: string | null; department: string | null; preparedBy: string | null;
  approvedBy: string | null; sectionIncharge: string | null; items: string;
  status: string; createdByName: string | null;
  pos?: { id: number; label: string }[];   // the PO(s) made against it
}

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
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editNo, setEditNo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = usePageState("q", "");
  const [sort, setSort] = usePageState<DemandSort>("sort", "numDesc");
  // No PO = nothing ordered against the demand yet; PO made = at least one PO raised from it.
  const [poTab, setPoTab] = usePageState<"all" | "nopo" | "po">("poTab", "all");
  const hasPo = (d: Demand) => (d.pos?.length ?? 0) > 0;
  const poCounts = { all: datedRows.length, nopo: datedRows.filter(d => !hasPo(d)).length, po: datedRows.filter(hasPo).length };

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

  async function del(d: Demand) {
    if (!confirm(`Delete Demand #${d.demandNo}?`)) return;
    const res = await fetch(`/api/procurement/demands/${d.id}`, { method: "DELETE" });
    if (res.ok) router.refresh(); else alert("Delete failed");
  }

  // Search across number, people, department and every line item (material,
  // required-for, remarks).
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const inTab = datedRows.filter(d => poTab === "all" ? true : poTab === "nopo" ? !hasPo(d) : hasPo(d));
    const found = !s ? inTab : inTab.filter(d => {
      const items = parseItems<DemandItem>(d.items);
      const hay = [
        `#${d.demandNo}`, String(d.demandNo), ...(d.pos ?? []).map(p => `#${p.label}`), d.demandBy, d.department, d.preparedBy, d.approvedBy,
        ...items.flatMap(it => [it.material, it.requiredFor, it.remarks]),
      ].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(s);
    });
    return [...found].sort(DEMAND_SORTS[sort]);
  }, [datedRows, q, sort, poTab]);

  return (
    <div className="fade-up">
      <ReportExportControls range={reportRange} filename="demand-register" sheet={{sheetName:"Demands", title:"MATERIAL DEMAND REGISTER", headers:["Material","Demand #","Date","Required by","Requested by","Department","Required for","Quantity","Remarks","Status","PO #"], colWidths:[34,12,14,14,22,22,24,12,30,14,16], rows:shown.flatMap(d=>{const lines=parseItems<DemandItem>(d.items);return (lines.length?lines:[blankItem(1)]).map(it=>[it.material,d.demandNo,fmtDate(d.date),fmtDate(d.requiredBy),d.demandBy,d.department,it.requiredFor,it.quantity,it.remarks,d.status,(d.pos??[]).length?(d.pos??[]).map(p=>p.label).join(", "):"No PO"]);})}} chips={<StatChip label="Demands" value={shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`} />} search={<SearchBox width={270} value={q} onChange={setQ} placeholder="🔍  Search number, person, item…" />} sort={<SortBy options={DEMAND_SORT_OPTIONS} value={sort} onChange={setSort} minWidth={170} />} actions={canEdit ? <button onClick={() => { resetForm(); setOpen(o => !o); }} className="btn btn-primary">{open ? "✕ Close" : "＋ New Demand"}</button> : null} />

      <div className="tabs no-print" role="tablist" aria-label="Purchase order" style={{ marginBottom: 10 }}>
        {([["all", "All"], ["nopo", "No PO"], ["po", "PO made"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={poTab === k} className={`tab${poTab === k ? " active" : ""}`} onClick={() => setPoTab(k)}
            title={k === "nopo" ? "No purchase order made against these demands yet" : k === "po" ? "At least one PO made against the demand" : "Every demand"}>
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

      <div className="card fit-card">
        <table>
          <thead>
            <tr>
              <th>Demand #</th><th>Date</th><th>Required by</th><th>Demand by</th>
              <th>Department</th><th className="num">Items</th><th>Status</th><th>PO</th><th className="no-print" style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: "center", padding: 24, color: "var(--text3)" }}>{q.trim() ? "No demands match your search." : poTab === "nopo" ? "Every demand here has a PO." : poTab === "po" ? "No PO made against a demand yet." : "No demands yet."}</td></tr>
            ) : shown.map(d => (
              <tr
                key={d.id}
                onClick={() => router.push(`/procurement/demand/${d.id}`)}
                style={{ cursor: "pointer" }}
                title="Tap to view / print this demand"
              >
                <td style={{ fontWeight: 700, color: "var(--brand)" }}>#{d.demandNo}</td>
                <td>{fmtDate(d.date)}</td>
                <td>{fmtDate(d.requiredBy)}</td>
                <td>{d.demandBy || "—"}</td>
                <td>{d.department || "—"}</td>
                <td className="num">{parseItems<DemandItem>(d.items).length}</td>
                <td><StatusBadge status={d.status} /></td>
                <td onClick={e => e.stopPropagation()}><PoCell pos={d.pos ?? []} /></td>
                {/* stopPropagation so Edit/Delete don’t also fire the row’s
                    navigation on the way to their own click handler. */}
                <td className="no-print" style={{ textAlign: "right", whiteSpace: "nowrap" }} onClick={e => e.stopPropagation()}>
                  <Link href={`/procurement/demand/${d.id}`} className="btn btn-xs" style={{ marginRight: 4 }}>View</Link>
                  {canEdit && <button onClick={() => openEdit(d)} className="btn btn-xs" style={{ marginRight: 4 }}>Edit</button>}
                  {canDelete && <button onClick={() => del(d)} className="btn btn-xs" style={{ color: "#A32D2D" }}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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

// The PO(s) made against a demand, each opening its PO; or a red "No PO" while there is none.
function PoCell({ pos }: { pos: { id: number; label: string }[] }) {
  if (!pos.length) return <span style={{ padding: "2px 10px", borderRadius: 999, background: "#fde8e8", color: "#B91C1C", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>No PO</span>;
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {pos.map(p => <Link key={p.id} href={`/procurement/po/${p.id}`} style={{ color: "#15803D", fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }} title="Open this PO">#{p.label}</Link>)}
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
  };
  const c = map[status] || map.open;
  return <span style={{ padding: "2px 10px", borderRadius: 999, background: c.bg, color: c.fg, fontSize: 11, fontWeight: 700, textTransform: "capitalize" }}>{status}</span>;
}
const cellInput: React.CSSProperties = { width: "100%", minWidth: 90 };
