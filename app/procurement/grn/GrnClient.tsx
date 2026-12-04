"use client";
import Link from "next/link";
import ReportExportControls, { useReportRange, StatChip } from "@/components/ReportExportControls";
import { SearchBox, SortBy, type SortOption } from "@/components/ListControls";
import DescCell from "@/components/procurement/DescCell";
import { cmpText } from "@/lib/listTools";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePageState } from "@/lib/usePageState";
import { useCanEdit, useMe } from "@/components/MeProvider";
import { invoiceMessage, waLink, waNumber } from "@/lib/invoiceReminder";
import QcBadge, { qcText } from "@/components/procurement/QcBadge";
import { useColumnFilters } from "@/components/ColumnFilter";
import { parseItems, fmtDate, docNoLabel, parseInspection, qtyDifference, INSPECTION_RESULTS, checklistLabels, CATEGORY_VALUES, withValueCategories, type GrnItem, type GrnInspection, type InspectionPoint, type GrrChecklist } from "@/lib/procurement";
import ChecklistSettings from "./ChecklistSettings";

interface Grn {
  id: number; grnNo: number; gatePassNo: string | null; invNo: string | null; dcNo: string | null; poNo: number | null;
  inspection: string | null;
  registered: boolean | null;
  date: string; verifiedBy: string | null; receivedBy: string | null; items: string;
  supplierName?: string;   // its PO's supplier
  poPartial?: boolean;     // its PO is only partly received so far
  // Invoice reminder (lib/invoiceReminder.ts)
  waPhone?: string | null; waPerson?: string | null; remindDue?: boolean; remindedOn?: string | null; invoiceRemindedBy?: string | null;
  daysPending?: number;   // days since the GRR date (Karachi), for the reminder
}
interface OutLine { poSrNo: number; item: string; uom: string; remaining: string; ordered: string }
interface OpenPo {
  id: number; poNo: number; registered: boolean | null; supplierName: string | null; outstanding: OutLine[];
}

const blankItem = (n: number): GrnItem => ({ srNo: n, item: "", quantity: "", remarks: "", invoiceQty: "" });

// "numDesc" (highest GRR number first) is the order the page has always loaded in.
type GrnSort = "numDesc" | "numAsc" | "latest" | "oldest" | "gatePass" | "po" | "invoice";
const GRN_SORT_OPTIONS: SortOption<GrnSort>[] = [
  { value: "numDesc", label: "GRR # (highest first)" },
  { value: "numAsc", label: "GRR # (lowest first)" },
  { value: "latest", label: "Latest date" },
  { value: "oldest", label: "Oldest date" },
  { value: "gatePass", label: "Gate pass No" },
  { value: "po", label: "PO # (highest first)" },
  { value: "invoice", label: "Invoice No" },
];
const grnNewest = (a: Grn, b: Grn) => b.grnNo - a.grnNo;
const wrapCell: React.CSSProperties = { whiteSpace: "normal", maxWidth: 170, wordBreak: "break-word" };
const GRN_SORTS: Record<GrnSort, (a: Grn, b: Grn) => number> = {
  numDesc: grnNewest,
  numAsc: (a, b) => a.grnNo - b.grnNo,
  latest: (a, b) => (b.date || "").localeCompare(a.date || "") || grnNewest(a, b),
  oldest: (a, b) => (a.date || "").localeCompare(b.date || "") || grnNewest(a, b),
  gatePass: (a, b) => cmpText(a.gatePassNo, b.gatePassNo) || grnNewest(a, b),
  po: (a, b) => (b.poNo ?? 0) - (a.poNo ?? 0) || grnNewest(a, b),
  invoice: (a, b) => cmpText(a.invNo, b.invNo) || grnNewest(a, b),
};

export default function GrnClient({ rows, openPos, checklist }: { rows: Grn[]; openPos: OpenPo[]; checklist: GrrChecklist }) {
  const router = useRouter();
  const reportRange = useReportRange(rows);
  const datedRows = reportRange.rows;
  const canEdit = useCanEdit("grn");
  const canDelete = useCanEdit("grn.delete");
  const canSettings = useCanEdit("grn.settings");
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editNo, setEditNo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [listFilter, setListFilter] = usePageState<"all" | "reg" | "unreg">("listFilter", "all");
  // A GRR is "final" once its invoice number is in; without it, it's pending.
  const [invFilter, setInvFilter] = usePageState<"all" | "final" | "pending" | "rejected">("invFilter", "all");
  const [q, setQ] = usePageState("q", "");
  const [sort, setSort] = usePageState<GrnSort>("sort", "numDesc");

  // Which list the GRR belongs to — fixes its sequence (15000 vs 15000u).
  const [registered, setRegistered] = useState<boolean | null>(null);
  const [poId, setPoId] = useState("");
  const [poNoManual, setPoNoManual] = useState("");
  const [manualGrnNo, setManualGrnNo] = useState(""); // unregistered only — blank = auto
  const [gatePassNo, setGatePassNo] = useState("");
  const [invNo, setInvNo] = useState("");
  const [dcNo, setDcNo] = useState("");
  // The incoming-material inspection. Its date starts empty: the inspector writes it.
  const [inspection, setInspection] = useState<GrnInspection>(() => parseInspection(null));
  const setInsp = (patch: Partial<GrnInspection>) => setInspection(x => ({ ...x, ...patch }));
  // Ticking a category adds its points; unticking drops it and whatever was ticked in it.
  const toggleCategory = (id: string, on: boolean) => setInspection(x => {
    const checks = { ...x.checks };
    if (!on) for (const k of Object.keys(checks)) if (k.startsWith(id + ".")) delete checks[k];
    return { ...x, categories: on ? [...x.categories, id] : x.categories.filter(c => c !== id), checks };
  });
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [verifiedBy, setVerifiedBy] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [items, setItems] = useState<GrnItem[]>([blankItem(1), blankItem(2), blankItem(3)]);

  function resetForm() {
    setEditId(null); setEditNo(null); setRegistered(null);
    setPoId(""); setPoNoManual(""); setManualGrnNo(""); setGatePassNo(""); setInvNo(""); setDcNo(""); setInspection(parseInspection(null)); setDate(new Date().toISOString().slice(0, 10));
    setVerifiedBy(""); setReceivedBy("");
    setItems([blankItem(1), blankItem(2), blankItem(3)]); setErr("");
  }
  // One "New GRR" flow — the PO you pick decides the list: a registered PO
  // sends the GRR to the registered list (15000 series), an unregistered PO to
  // the unregistered list (15000u series). A standalone GRR (no PO) picks its
  // list with the small toggle in the form.
  function startCreate() {
    resetForm();
    setOpen(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openEdit(g: Grn) {
    setEditId(g.id); setEditNo(g.grnNo); setRegistered(g.registered); setPoId("");
    setPoNoManual(g.poNo != null ? String(g.poNo) : "");
    setManualGrnNo(g.registered === false ? String(g.grnNo) : "");
    setGatePassNo(g.gatePassNo || ""); setInvNo(g.invNo || ""); setDcNo(g.dcNo || "");
    setInspection(withValueCategories(parseInspection(g.inspection)));
    setDate((g.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10));
    setVerifiedBy(g.verifiedBy || ""); setReceivedBy(g.receivedBy || "");
    const its = parseItems<GrnItem>(g.items);
    setItems(its.length
      ? its.map((it, i) => ({ srNo: i + 1, item: it.item || "", quantity: it.quantity || "", remarks: it.remarks || "", poSrNo: it.poSrNo, invoiceQty: it.invoiceQty || "" }))
      : [blankItem(1)]);
    setErr(""); setOpen(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function pickPo(id: string) {
    setPoId(id);
    const p = openPos.find(x => String(x.id) === id);
    if (!p) { setRegistered(null); return; }   // "None" → standalone, list chosen below
    setPoNoManual(String(p.poNo));             // auto-fill the ref, still editable
    setRegistered(p.registered);               // the PO decides which list this GRR lands in
    // Only the lines still awaiting delivery, pre-filled with what's outstanding.
    if (p.outstanding.length) {
      setItems(p.outstanding.map((o, i) => ({
        srNo: i + 1, item: o.item, quantity: o.remaining, remarks: "", poSrNo: o.poSrNo, invoiceQty: "",
      })));
    }
  }
  function setItem(i: number, k: "item" | "quantity" | "remarks" | "invoiceQty", v: string) { setItems(l => l.map((it, idx) => idx === i ? { ...it, [k]: v } : it)); }
  function addRow() { setItems(l => [...l, blankItem(l.length + 1)]); }
  function removeRow(i: number) { setItems(l => l.filter((_, idx) => idx !== i).map((it, idx) => ({ ...it, srNo: idx + 1 }))); }

  async function save() {
    if (!editId && !poId && registered == null) {
      setErr("Pick a PO, or choose Registered / Unregistered for this standalone GRR."); return;
    }
    setBusy(true); setErr("");
    try {
      const clean = items.filter(it => it.item.trim());
      const res = await fetch(editId ? `/api/procurement/grns/${editId}` : "/api/procurement/grns", {
        method: editId ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ poId: poId || null, poNo: poNoManual, manualGrnNo, registered, gatePassNo, invNo, dcNo, inspection, date, verifiedBy, receivedBy, items: clean }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Save failed"); }
      setOpen(false); resetForm(); router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  }
  // The WhatsApp invoice reminder: open the chat with the message typed (in the click itself, so the browser
  // doesn't block it), then record the click so the blink hides until the next reminder day.
  const me = useMe();
  async function chase(g: Grn) {
    let phone = g.waPhone || null, typed = "";
    if (!phone) {
      const v = prompt(`No contact number on file for ${g.supplierName || "this supplier"}.\n\nEnter the concerned person's WhatsApp number (e.g. 0300-1234567):`);
      if (v == null) return;
      phone = waNumber(v);
      if (!phone) { alert("That doesn't look like a phone number."); return; }
      typed = v.trim();
    }
    const items = parseItems<GrnItem>(g.items).map(it => [it.item, it.quantity].filter(s => s && String(s).trim()).join(" — "));
    const text = invoiceMessage({ person: g.waPerson, user: me.user?.name || "Procurement", items,
      poNo: g.poNo != null ? docNoLabel(g.poNo, g.registered) : null, grnNo: docNoLabel(g.grnNo, g.registered), date: fmtDate(g.date), days: g.daysPending });
    window.open(waLink(phone, text), "_blank", "noopener");
    const res = await fetch(`/api/procurement/grns/${g.id}/invoice-reminder`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(typed ? { phone: typed } : {}) });
    if (res.ok) router.refresh(); else alert((await res.json().catch(() => ({}))).error || "Couldn't save the reminder");
  }

  async function del(g: Grn) {
    if (!confirm(`Delete GRR #${docNoLabel(g.grnNo, g.registered)}? It moves to the Archive and can be restored from there.`)) return;
    const res = await fetch(`/api/procurement/grns/${g.id}`, { method: "DELETE" });
    if (res.ok) router.refresh(); else alert("Delete failed");
  }

  // ---- Registered / Unregistered GRR lists ----
  const counts = {
    all: datedRows.length,
    reg: datedRows.filter(g => g.registered === true).length,
    unreg: datedRows.filter(g => g.registered === false).length,
  };
  const shownRows = datedRows.filter(g =>
    listFilter === "all" ? true
    : listFilter === "reg" ? g.registered === true
    : g.registered === false);

  // ---- Final (invoice in) vs Pending (awaiting invoice), within the list above ----
  const hasInv = (g: Grn) => !!(g.invNo && g.invNo.trim());
  // QC rejected: the inspection on the GRR rejected the goods, or accepted only part of them.
  const qcRejected = (g: Grn) => { const r = parseInspection(g.inspection).result; return r === "rejected" || r === "partial"; };
  const invCounts = {
    all: shownRows.length,
    final: shownRows.filter(hasInv).length,
    pending: shownRows.filter(g => !hasInv(g)).length,
    rejected: shownRows.filter(qcRejected).length,
  };
  const toChase = shownRows.filter(g => g.remindDue).length;   // invoice reminders due today
  const base = invFilter === "all" ? shownRows : invFilter === "final" ? shownRows.filter(hasInv)
    : invFilter === "rejected" ? shownRows.filter(qcRejected) : shownRows.filter(g => !hasInv(g));

  // Search GRR#, PO#, gate-pass, invoice, sign-off names and every item line.
  const qs = q.trim().toLowerCase();
  const found = !qs ? base : base.filter(g => {
    const its = parseItems<GrnItem>(g.items);
    const hay = [
      `#${docNoLabel(g.grnNo, g.registered)}`, String(g.grnNo),
      g.poNo != null ? `#${docNoLabel(g.poNo, g.registered)}` : "", String(g.poNo ?? ""),
      g.gatePassNo, g.invNo, g.dcNo, g.receivedBy, g.verifiedBy,
      ...its.flatMap(it => [it.item, it.remarks]),
    ].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(qs);
  });
  const listed = [...found].sort(GRN_SORTS[sort]);
  // Green ▼ column filters (as the Tracker Sale Report): a tick list where values repeat, a search where they don't.
  const cf = useColumnFilters(listed, {
    gatePass: { label: "Gate Pass No", kind: "search", get: g => g.gatePassNo },
    grnNo: { label: "GRR #", kind: "search", get: g => `#${docNoLabel(g.grnNo, g.registered)}` },
    invNo: { label: "Inv No", kind: "search", get: g => (g.invNo && g.invNo.trim() ? g.invNo : "Pending") },
    dcNo: { label: "DC No", kind: "search", get: g => g.dcNo },
    poNo: { label: "PO #", kind: "search", get: g => (g.poNo != null ? `#${docNoLabel(g.poNo, g.registered)}` : "") },
    date: { label: "Date", kind: "search", get: g => fmtDate(g.date) },
    supplier: { label: "Supplier", kind: "list", get: g => g.supplierName || "" },
    desc: { label: "Description", kind: "search", get: g => parseItems<GrnItem>(g.items).map(it => it.item || "").filter(s => s.trim()) },
    qc: { label: "QC", kind: "list", get: g => qcText(parseInspection(g.inspection).result) },
    category: { label: "Category", kind: "list", get: g => checklistLabels(checklist, parseInspection(g.inspection).categories).split(", ").filter(Boolean) },
    grammage: { label: "Grammage", kind: "search", get: g => parseInspection(g.inspection).grammage },
  });
  const shown = cf.rows;

  return (
    <div className="fade-up">
      <ReportExportControls range={reportRange} filename="grn-register" sheet={{sheetName:"GRR", title:"GOODS RECEIPTS REGISTER", headers:["Item","GRR #","Date","PO #","Gate Pass","Invoice","DC No","Invoice Qty","Quantity","Remarks","Inspection","Category","Board Grammage","Viscosity","Inspection Date","Inspection Remarks","Received by","Verified by"], colWidths:[34,12,14,12,18,18,16,12,12,30,26,24,16,16,16,30,24,24], rows:shown.flatMap(g=>{const lines=parseItems<GrnItem>(g.items);const ins=parseInspection(g.inspection);const result=ins.result?INSPECTION_RESULTS[ins.result].choice:"";return (lines.length?lines:[blankItem(1)]).map(it=>[it.item,docNoLabel(g.grnNo,g.registered),fmtDate(g.date),docNoLabel(g.poNo,g.registered),g.gatePassNo,g.invNo,g.dcNo,it.invoiceQty||"",it.quantity,it.remarks,result,checklistLabels(checklist,ins.categories),ins.grammage,ins.viscosity,ins.date?fmtDate(ins.date):"",ins.remarks,g.receivedBy,g.verifiedBy]);})}} chips={<StatChip label="GRRs" value={shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`} />} search={<SearchBox width={270} value={q} onChange={setQ} placeholder="🔍  Search GRR, PO, gate pass, item…" />} sort={<SortBy options={GRN_SORT_OPTIONS} value={sort} onChange={setSort} minWidth={170} />} actions={canEdit ? <>
        {canSettings && <button onClick={() => setSettingsOpen(v => !v)} className="btn" title="The inspection checklist: categories and their points">⚙ Settings</button>}
        {open ? <button onClick={() => setOpen(false)} className="btn btn-primary">✕ Close</button> : <button onClick={startCreate} className="btn btn-primary">＋ New GRR</button>}
      </> : null} />

      <div className="no-print" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <div className="tabs" role="tablist" aria-label="Invoice">
          {([["all", "All"], ["pending", "Invoice pending"], ["final", "Finalized"], ["rejected", "QC rejected"]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={invFilter === k} className={`tab${invFilter === k ? " active" : ""}`} onClick={() => setInvFilter(k)}
              title={k === "pending" ? "GRR made, the supplier's invoice number not in yet" : k === "final" ? "Invoice number in — the GRR is complete" : k === "rejected" ? "QC rejected the goods, or accepted only part of them" : "Every GRR"}>
              {label} <span style={{ opacity: 0.8 }}>{invCounts[k]}</span>
              {k === "pending" && canEdit && toChase > 0 && <span style={{ marginLeft: 6, padding: "0 7px", borderRadius: 999, background: "#25D366", color: "#fff", fontSize: 11, fontWeight: 700 }} title="Invoice reminders due today — the blinking WhatsApp buttons">{toChase} to chase</span>}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <FilterTab label="All" n={counts.all} active={listFilter === "all"} onClick={() => setListFilter("all")} />
          <FilterTab label="Registered" n={counts.reg} active={listFilter === "reg"} onClick={() => setListFilter("reg")} color="#166534" />
          <FilterTab label="Unregistered" n={counts.unreg} active={listFilter === "unreg"} onClick={() => setListFilter("unreg")} color="#9A3412" />
        </div>
      </div>


      {settingsOpen && canSettings && (
        <ChecklistSettings checklist={checklist} onClose={() => setSettingsOpen(false)}
          onSaved={() => { setSettingsOpen(false); router.refresh(); }} />
      )}

      {open && canEdit && (
        <div className="card no-print" style={{ marginBottom: 18, padding: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>
            {editId ? `✏️ Edit GRR #${docNoLabel(editNo, registered)}` : "＋ New GRR"}
          </div>

          {(!editId && !poId) ? (
            // Standalone GRR (no PO) — pick a list, or choose a PO below to follow its list.
            <div style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)" }}>Standalone GRR — list:</span>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                <input type="radio" name="grnreg" checked={registered === true} onChange={() => setRegistered(true)} /> Registered
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                <input type="radio" name="grnreg" checked={registered === false} onChange={() => setRegistered(false)} /> Unregistered
              </label>
              <span style={{ fontSize: 11.5, color: "var(--text3)" }}>…or pick a PO below and the GRR follows that PO&apos;s list.</span>
            </div>
          ) : (
            <div style={{
              display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12,
              padding: "6px 12px", borderRadius: 8, fontSize: 12.5,
              background: registered === false ? "#fff7ed" : "#f0fdf4",
              border: `1px solid ${registered === false ? "#fed7aa" : "#bbf7d0"}`,
              color: registered === false ? "#9A3412" : "#166534",
            }}>
              <b>{registered === false ? "Unregistered list" : "Registered list"}</b>
              <span style={{ color: "var(--text3)" }}>
                {registered === false ? "— 15000u series" : "— 15000 series"}{poId ? " · from the selected PO" : ""}
              </span>
            </div>
          )}

          {err && <div style={{ color: "#7C1F1F", fontSize: 13, marginBottom: 10 }}>{err}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12, marginBottom: 14 }}>
            {registered === false && (
              <Field label="GRR Number (leave blank to auto-number)">
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <input value={manualGrnNo} onChange={e => setManualGrnNo(e.target.value.replace(/[^0-9]/g, ""))} className="auth-input"
                    inputMode="numeric" placeholder="e.g. 15005" style={{ flex: 1 }} />
                  <span style={{ fontWeight: 800, color: "#9A3412", fontSize: 15 }}>u</span>
                </div>
              </Field>
            )}
            <Field label="For PO (optional) — decides the list · only POs marked received on the PO tab">
              <select value={poId} onChange={e => pickPo(e.target.value)} className="auth-input">
                <option value="">— None (standalone GRR) —</option>
                <optgroup label="Registered POs">
                  {openPos.filter(p => p.registered === true).map(p => <option key={p.id} value={p.id}>PO #{docNoLabel(p.poNo, p.registered)}{p.supplierName ? ` · ${p.supplierName}` : ""}</option>)}
                </optgroup>
                <optgroup label="Unregistered POs">
                  {openPos.filter(p => p.registered === false).map(p => <option key={p.id} value={p.id}>PO #{docNoLabel(p.poNo, p.registered)}{p.supplierName ? ` · ${p.supplierName}` : ""}</option>)}
                </optgroup>
              </select>
            </Field>
            <Field label="PO Ref No (or type manually)">
              <input value={poNoManual} onChange={e => setPoNoManual(e.target.value)} className="auth-input"
                inputMode="numeric" placeholder="e.g. 10012" />
            </Field>
            <Field label="Inward gate pass No">
              <input value={gatePassNo} onChange={e => setGatePassNo(e.target.value)} className="auth-input"
                placeholder="e.g. 12001" />
            </Field>
            <Field label="Inv No">
              <input value={invNo} onChange={e => setInvNo(e.target.value)} className="auth-input"
                placeholder="Supplier invoice #" />
            </Field>
            <Field label="Delivery Challan (DC) No">
              <input value={dcNo} onChange={e => setDcNo(e.target.value)} className="auth-input"
                placeholder="Supplier DC #" />
            </Field>
            <Field label="Date"><input type="date" value={date} onChange={e => setDate(e.target.value)} className="auth-input" /></Field>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", marginBottom: 6 }}>ITEMS RECEIVED</div>
          {poId && (
            <div style={{ fontSize: 11.5, color: "#185FA5", background: "#e0f2fe", border: "1px solid #bae6fd", borderRadius: 6, padding: "6px 10px", marginBottom: 8 }}>
              Only items still awaiting delivery on this PO are shown, pre-filled with the outstanding quantity. Adjust the quantity to what actually arrived — the rest stays open for a later GRR.
            </div>
          )}
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%" }}>
              <thead><tr><th style={{ width: 44 }}>S.No</th><th>Item(s)</th><th style={{ width: 110 }}>Invoice Qty</th><th style={{ width: 120 }}>Received Qty</th><th style={{ width: 70, textAlign: "center" }}>Diff.</th><th>Remarks</th><th style={{ width: 36 }}></th></tr></thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={i}>
                    <td style={{ textAlign: "center", color: "var(--text3)" }}>{it.srNo}</td>
                    <td><input value={it.item} onChange={e => setItem(i, "item", e.target.value)} className="auth-input" style={cellInput} /></td>
                    <td><input value={it.invoiceQty || ""} onChange={e => setItem(i, "invoiceQty", e.target.value)} className="auth-input" style={cellInput} placeholder="as invoiced" /></td>
                    <td><input value={it.quantity} onChange={e => setItem(i, "quantity", e.target.value)} className="auth-input" style={cellInput} /></td>
                    <td style={{ textAlign: "center", fontWeight: 700 }}>{(() => {
                      // Received − invoiced: red when short, amber when over.
                      const d = qtyDifference(it.invoiceQty, it.quantity);
                      return d === null ? <span style={{ color: "var(--text3)" }}>—</span>
                        : <span style={{ color: d < 0 ? "#DC2626" : d > 0 ? "#B45309" : "#15803D" }}>{d > 0 ? `+${d}` : d}</span>;
                    })()}</td>
                    <td><input value={it.remarks || ""} onChange={e => setItem(i, "remarks", e.target.value)} className="auth-input" style={cellInput} placeholder="e.g. 2 short, damaged…" /></td>
                    <td style={{ textAlign: "center" }}><button onClick={() => removeRow(i)} style={{ background: "none", border: "none", color: "#A32D2D", cursor: "pointer", fontSize: 16 }}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button onClick={addRow} className="btn btn-sm" style={{ marginTop: 8 }}>＋ Add row</button>

          {/* The incoming-material inspection, printed as part of this GRR. */}
          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", margin: "16px 0 6px" }}>INCOMING MATERIAL INSPECTION</div>
          <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12, background: "var(--bg2)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
              <Field label="Date of inspection (filled by the inspector)">
                <input type="date" value={inspection.date} onChange={e => setInsp({ date: e.target.value })} className="auth-input" />
              </Field>
              <Field label="Result">
                <select value={inspection.result} onChange={e => setInsp({ result: e.target.value as GrnInspection["result"] })} className="auth-input">
                  <option value="">— not inspected yet —</option>
                  {Object.entries(INSPECTION_RESULTS).map(([k, r]) => <option key={k} value={k}>{r.choice}</option>)}
                </select>
              </Field>
            </div>
            <div style={{ marginTop: 12 }}>
              <span className="auth-field-label">Category of material — tick every one that applies</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 8px", marginTop: 4 }}>
                {checklist.categories.map(c => {
                  const on = inspection.categories.includes(c.id);
                  return (
                    <label key={c.id} style={{
                      display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 13,
                      padding: "4px 10px", borderRadius: 8, border: `1px solid ${on ? "var(--brand)" : "var(--border)"}`,
                      background: on ? "var(--brand-light, #fbeaea)" : "var(--bg)",
                    }}>
                      <input type="checkbox" checked={on} onChange={e => toggleCategory(c.id, e.target.checked)} /> {c.label}
                    </label>
                  );
                })}
              </div>
            </div>
            <PointsTable title="General checks (all items)" points={checklist.general} checks={inspection.checks} onChange={checks => setInsp({ checks })} />
            {checklist.categories.filter(c => inspection.categories.includes(c.id)).map(c => {
              const v = CATEGORY_VALUES[c.id];
              return (
                <PointsTable key={c.id} title={c.label} points={c.points} checks={inspection.checks} onChange={checks => setInsp({ checks })}
                  value={v ? { label: v.label, hint: v.hint, text: inspection[v.field], onChange: t => setInsp({ [v.field]: t }) } : undefined} />
              );
            })}
            <div style={{ marginTop: 12 }}>
            <Field label="Remarks">
              <input value={inspection.remarks} onChange={e => setInsp({ remarks: e.target.value })} className="auth-input" placeholder="e.g. GOOD" />
            </Field>
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", margin: "14px 0 6px" }}>SIGN-OFF</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
            <Field label="Checked by"><input value={verifiedBy} onChange={e => setVerifiedBy(e.target.value)} className="auth-input" /></Field>
            <Field label="Received by (Store In-Charge)"><input value={receivedBy} onChange={e => setReceivedBy(e.target.value)} className="auth-input" /></Field>
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={save} disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save GRR"}</button>
            <button onClick={() => setOpen(false)} className="btn">Cancel</button>
          </div>
        </div>
      )}

      {cf.chips}
      {cf.modal}
      <div className="card fit-card fit-wide">
        <table>
          {/* Gate pass, GRR #, Description, Supplier, Inv No, DC No, PO #, Date, Items, QC, Category, Grammage, Actions */}
          <colgroup>{[6, 5.5, 14, 11, 9.5, 5.5, 6, 7.5, 4, 8, 6.5, 6.5, 10].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
          <thead><tr><th>Gate Pass No {cf.head("gatePass")}</th><th>GRR # {cf.head("grnNo")}</th><th>Description {cf.head("desc")}</th><th>Supplier {cf.head("supplier")}</th><th>Inv No {cf.head("invNo")}</th><th>DC No {cf.head("dcNo")}</th><th>PO # {cf.head("poNo")}</th><th>Date {cf.head("date")}</th><th className="num">Items</th><th style={{ textAlign: "center" }}>QC {cf.head("qc")}</th><th>Category {cf.head("category")}</th><th>Grammage {cf.head("grammage")}</th><th className="no-print" style={{ textAlign: "right" }}>Actions</th></tr></thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={13} style={{ textAlign: "center", padding: 24, color: "var(--text3)" }}>{cf.active ? "No GRRs match the column filters." : qs ? "No GRRs match your search." : invFilter === "pending" ? "No GRRs pending an invoice." : invFilter === "final" ? "No finalised GRRs yet." : invFilter === "rejected" ? "No GRRs with goods rejected by QC." : `No GRRs${listFilter !== "all" ? " in this list" : ""} yet.`}</td></tr>
            ) : shown.map(g => (
              <tr
                key={g.id}
                onClick={() => router.push(`/procurement/grn/${g.id}`)}
                style={{ cursor: "pointer" }}
                title="Tap to view / print this GRR"
              >
                <td style={{ fontWeight: 700, color: "var(--brand)" }}>{g.gatePassNo || "—"}</td>
                <td>#{docNoLabel(g.grnNo, g.registered)}</td>
                <DescCell names={parseItems<GrnItem>(g.items).map(it => it.item || "")} />
                <td>{g.supplierName || <span style={{ color: "var(--text3)" }}>—</span>}</td>
                {/* Long invoice / DC numbers wrap instead of stretching the table off the screen. */}
                <td style={wrapCell}>{g.invNo && g.invNo.trim()
                  ? g.invNo
                  : <span style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                      <span style={{ padding: "2px 8px", borderRadius: 999, background: "#fef3c7", color: "#B45309", fontSize: 10.5, fontWeight: 700 }}>Pending</span>
                      {canEdit && <button type="button" className={`wa-btn no-print${g.remindDue ? " wa-blink" : ""}`} onClick={() => chase(g)}
                        title={(g.remindDue ? "Invoice reminder due — " : "") + `WhatsApp ${g.waPerson || g.supplierName || "the supplier"} about the invoice${g.waPhone ? "" : " (you'll be asked for the number)"}${g.remindedOn ? `
Last reminded ${fmtDate(g.remindedOn)}${g.invoiceRemindedBy ? ` by ${g.invoiceRemindedBy}` : ""}` : ""}`}
                        aria-label="WhatsApp invoice reminder">
                        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.5-.3Z"/></svg>
                      </button>}
                      {g.daysPending != null && g.daysPending > 0 && <span style={{ flexBasis: "100%", fontSize: 10.5, fontWeight: 600, color: g.daysPending >= 10 ? "#A32D2D" : "var(--text3)", lineHeight: 1.2 }} title="Days since the GRR date with no invoice">{g.daysPending === 1 ? "1 day" : `${g.daysPending} days`}</span>}
                    </span>}</td>
                <td style={wrapCell}>{g.dcNo && g.dcNo.trim() ? g.dcNo : <span style={{ color: "var(--text3)" }}>—</span>}</td>
                <td>{g.poNo != null ? `#${docNoLabel(g.poNo, g.registered)}` : "—"}
                  {g.poPartial && <div title="This GRR's PO is only partly received — the rest of the order is still to come" style={{ fontSize: 10.5, fontWeight: 700, color: "#B45309", lineHeight: 1.2 }}>PO part done</div>}</td>
                <td>{fmtDate(g.date)}</td>
                <td className="num">{parseItems<GrnItem>(g.items).length}</td>
                <td style={{ textAlign: "center" }}><QcBadge result={parseInspection(g.inspection).result} /></td>
                <td>{checklistLabels(checklist, parseInspection(g.inspection).categories) || <span style={{ color: "var(--text3)" }}>—</span>}</td>
                <QcPoints raw={g.inspection} />
                <td className="no-print" style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                  <Link href={`/procurement/grn/${g.id}`} className="btn btn-xs" style={{ marginRight: 4 }}>View</Link>
                  {canEdit && <button onClick={() => openEdit(g)} className="btn btn-xs" style={{ marginRight: 4 }}>Edit</button>}
                  {canDelete && <button onClick={() => del(g)} className="btn btn-xs btn-restricted">Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// The checks a GRR's QC result rests on. Ticked or not only means something
// once it has been inspected, so until then they read "—".
function QcPoints({ raw }: { raw: string | null }) {
  const ins = parseInspection(raw);
  return <td>{ins.grammage || <span style={{ color: "var(--text3)" }}>—</span>}</td>;
}

// A block of inspection points, each OK or Not OK; clicking the chosen one again clears it.
// `value`: the category's own row, where the reading is written instead of ticked.
function PointsTable({ title, points, checks, onChange, value }: {
  title: string; points: InspectionPoint[]; checks: GrnInspection["checks"]; onChange: (c: GrnInspection["checks"]) => void;
  value?: { label: string; hint: string; text: string; onChange: (t: string) => void };
}) {
  const set = (key: string, v: "ok" | "no") => {
    const next = { ...checks };
    if (next[key] === v) delete next[key]; else next[key] = v;
    onChange(next);
  };
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", marginBottom: 4 }}>{title}</div>
      <table style={{ width: "100%" }}>
        <thead><tr><th style={{ width: 36 }}>No.</th><th>Inspection point</th><th style={{ width: 56, textAlign: "center" }}>OK</th><th style={{ width: 70, textAlign: "center" }}>Not OK</th></tr></thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={p.key}>
              <td style={{ textAlign: "center", color: "var(--text3)" }}>{i + 1}</td>
              <td>{p.text}</td>
              <td style={{ textAlign: "center" }}><input type="checkbox" checked={checks[p.key] === "ok"} onChange={() => set(p.key, "ok")} aria-label={`OK: ${p.text}`} /></td>
              <td style={{ textAlign: "center" }}><input type="checkbox" checked={checks[p.key] === "no"} onChange={() => set(p.key, "no")} aria-label={`Not OK: ${p.text}`} /></td>
            </tr>
          ))}
          {value && (
            <tr>
              <td style={{ textAlign: "center", color: "var(--text3)" }}>{points.length + 1}</td>
              <td>{value.label}</td>
              <td colSpan={2} style={{ padding: "4px 8px" }}>
                <input value={value.text} onChange={e => value.onChange(e.target.value)} className="auth-input" placeholder={value.hint}
                  style={{ width: "100%", minWidth: 110 }} maxLength={60} aria-label={value.label} />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label><span className="auth-field-label">{label}</span>{children}</label>;
}
// Registered / Unregistered filter pill above the GRR register.
function FilterTab({ label, n, active, onClick, color = "var(--brand)" }: {
  label: string; n: number; active: boolean; onClick: () => void; color?: string;
}) {
  return (
    <button onClick={onClick} style={{
      padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: "pointer",
      border: `1px solid ${active ? color : "var(--border)"}`,
      background: active ? color : "transparent",
      color: active ? "#fff" : "var(--text2)",
    }}>{label} <span style={{ opacity: 0.85 }}>({n})</span></button>
  );
}
const cellInput: React.CSSProperties = { width: "100%", minWidth: 90 };
