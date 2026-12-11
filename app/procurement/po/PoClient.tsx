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
import DescCell from "@/components/procurement/DescCell";
import { useColumnFilters } from "@/components/ColumnFilter";
import { parseItems, fmtDate, poLineMoney, fmtMoney, poGrandTotal, poWholeDiscount, poDiscountInput, financialYear, normSupplier, docNoLabel, UNREGISTERED_YEAR_LIMIT, PO_DEFAULT_TERMS, PO_DEFAULT_TAX, type PoItem, type DemandItem } from "@/lib/procurement";

interface Po {
  id: number; poNo: number; demandNo: number | null; date: string;
  supplierName: string | null; supplierBrand: string | null; supplierAddress: string | null; supplierPhone: string | null;
  supplierConcernedPerson: string | null; supplierNtn: string | null; supplierStrn: string | null;
  expectedDate: string | null; terms: string | null; orderPlacedBy: string | null;
  items: string; status: string; registered: boolean | null; discount: number | null; discountText?: string | null;
  receivedAt?: string | null; receivedBy?: string | null;   // goods physically in (Mark received), before the GRR
  cancelledAt?: string | null; cancelledBy?: string | null; cancelReason?: string | null;   // PO tab → Cancel
  grrs?: { id: number; label: string; invoicePending: boolean; date?: string }[];   // the GRR(s) made against it
}
const poNames = (p: { items: string }) => parseItems<PoItem>(p.items).map(it => it.description || it.item || "").filter(s => s.trim());
interface OpenDemand {
  id: number; demandNo: number; demandBy: string | null; items: string;
}
interface Supplier {
  id: number; name: string; brand: string | null; address: string | null; contact: string | null;
  concernedPerson: string | null; ntn: string | null; strn: string | null; registered: boolean | null;
}

const blankItem = (n: number): PoItem => ({ srNo: n, description: "", quantity: "", uom: "", rate: "", tax: String(PO_DEFAULT_TAX), discount: "" });

// "numDesc" (highest PO number first) is the order the page has always loaded in.
type PoSort = "numDesc" | "numAsc" | "latest" | "oldest" | "supplier" | "delivery" | "demand" | "status";
const PO_SORT_OPTIONS: SortOption<PoSort>[] = [
  { value: "numDesc", label: "PO # (highest first)" },
  { value: "numAsc", label: "PO # (lowest first)" },
  { value: "latest", label: "Latest date" },
  { value: "oldest", label: "Oldest date" },
  { value: "supplier", label: "Supplier" },
  { value: "delivery", label: "Delivery date" },
  { value: "demand", label: "Demand #" },
  { value: "status", label: "Status" },
];
const poNewest = (a: Po, b: Po) => b.poNo - a.poNo;
const PO_SORTS: Record<PoSort, (a: Po, b: Po) => number> = {
  numDesc: poNewest,
  numAsc: (a, b) => a.poNo - b.poNo,
  latest: (a, b) => (b.date || "").localeCompare(a.date || "") || poNewest(a, b),
  oldest: (a, b) => (a.date || "").localeCompare(b.date || "") || poNewest(a, b),
  supplier: (a, b) => cmpText(a.supplierName, b.supplierName) || poNewest(a, b),
  delivery: (a, b) => cmpText(a.expectedDate, b.expectedDate) || poNewest(a, b),
  demand: (a, b) => (b.demandNo ?? 0) - (a.demandNo ?? 0) || poNewest(a, b),
  status: (a, b) => cmpText(a.status, b.status) || poNewest(a, b),
};

export default function PoClient({ rows, openDemands, suppliers }: { rows: Po[]; openDemands: OpenDemand[]; suppliers: Supplier[] }) {
  const router = useRouter();
  const reportRange = useReportRange(rows);
  const datedRows = reportRange.rows;
  const canEdit = useCanEdit("po");
  const canDelete = useCanEdit("po.delete");
  const canSuppliers = useCanEdit("po.suppliers");
  const canReceive = useCanEdit("po.receive");
  const canCancel = useCanEdit("po.cancel");
  const [cancelling, setCancelling] = useState<Po | null>(null);
  // Pending = goods not in yet; Received = marked received (its GRR follows).
  // No GRR = marked received but no GRR made against it yet (a closed PO isn't waiting for one).
  const [recvTab, setRecvTab] = usePageState<"all" | "pending" | "received" | "partial" | "nogrr" | "cancelled">("recvTab", "all");
  const [marking, setMarking] = useState<Po | null>(null);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editNo, setEditNo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const [demandId, setDemandId] = useState("");
  const [demandNoManual, setDemandNoManual] = useState("");
  const [manualPoNo, setManualPoNo] = useState(""); // unregistered only — blank = auto
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [supplierList, setSupplierList] = useState<Supplier[]>(suppliers);
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [supplierMsg, setSupplierMsg] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierBrand, setSupplierBrand] = useState("");
  const [supplierAddress, setSupplierAddress] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierConcernedPerson, setSupplierConcernedPerson] = useState("");
  const [supplierNtn, setSupplierNtn] = useState("");
  const [supplierStrn, setSupplierStrn] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [terms, setTerms] = useState(PO_DEFAULT_TERMS.join("\n"));
  const [orderPlacedBy, setOrderPlacedBy] = useState("");
  const [registered, setRegistered] = useState<boolean | null>(null);
  const [items, setItems] = useState<PoItem[]>([blankItem(1), blankItem(2), blankItem(3)]);
  const [poDiscount, setPoDiscount] = useState("");   // whole-PO discount as typed: "5000" or "5%"
  const [taxFilter, setTaxFilter] = usePageState<"all" | "reg" | "unreg" | "unmarked">("taxFilter", "all");
  const [q, setQ] = usePageState("q", "");
  const [sort, setSort] = usePageState<PoSort>("sort", "numDesc");

  function resetForm() {
    setEditId(null); setEditNo(null);
    setDemandId(""); setDemandNoManual(""); setManualPoNo(""); setDate(new Date().toISOString().slice(0, 10));
    setSelectedSupplierId(""); setSupplierMsg("");
    setSupplierName(""); setSupplierBrand(""); setSupplierAddress(""); setSupplierPhone("");
    setSupplierConcernedPerson(""); setSupplierNtn(""); setSupplierStrn("");
    setExpectedDate(""); setTerms(PO_DEFAULT_TERMS.join("\n")); setOrderPlacedBy("");
    setRegistered(null);
    setItems([blankItem(1), blankItem(2), blankItem(3)]); setPoDiscount(""); setErr("");
  }
  // Creating is list-bound: you start a PO in the Registered or Unregistered
  // list, and that decides its sequence (10000 vs 10000u). It can't be changed
  // afterwards, so the choice is made here, not with a toggle inside the form.
  function startCreate(reg: boolean) {
    resetForm();
    setRegistered(reg);
    setOpen(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openEdit(p: Po) {
    setEditId(p.id); setEditNo(p.poNo);
    setDemandId(""); setSelectedSupplierId(""); setSupplierMsg("");
    setDemandNoManual(p.demandNo != null ? String(p.demandNo) : "");
    setManualPoNo(p.registered === false ? String(p.poNo) : "");
    setDate((p.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10));
    setSupplierName(p.supplierName || ""); setSupplierBrand(p.supplierBrand || "");
    setSupplierAddress(p.supplierAddress || ""); setSupplierPhone(p.supplierPhone || "");
    setSupplierConcernedPerson(p.supplierConcernedPerson || "");
    setSupplierNtn(p.supplierNtn || ""); setSupplierStrn(p.supplierStrn || "");
    setExpectedDate((p.expectedDate || "").slice(0, 10));
    setTerms(p.terms || ""); setOrderPlacedBy(p.orderPlacedBy || "");
    setRegistered(p.registered);
    setPoDiscount(p.discountText || (p.discount ? String(p.discount) : ""));
    const its = parseItems<PoItem>(p.items);
    setItems(its.length
      ? its.map((it, i) => ({ srNo: i + 1, description: it.description || it.item || "", quantity: it.quantity || "", uom: it.uom || "", rate: it.rate || "", tax: it.tax ?? String(PO_DEFAULT_TAX), discount: it.discount || "" }))
      : [blankItem(1)]);
    setErr(""); setOpen(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // Remove the selected saved supplier from the directory (POs keep their copy).
  async function deleteSupplier() {
    const s = supplierList.find(x => String(x.id) === selectedSupplierId);
    if (!s) return;
    if (!confirm(`Remove "${s.name}" from the saved supplier list?`)) return;
    setSupplierMsg("");
    try {
      const res = await fetch("/api/procurement/suppliers", {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: s.id }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Delete failed"); }
      setSupplierList(list => list.filter(x => x.id !== s.id));
      setSelectedSupplierId("");
      setSupplierMsg("Removed from list ✓");
      setTimeout(() => setSupplierMsg(""), 2500);
    } catch (e) { setSupplierMsg(e instanceof Error ? e.message : "Delete failed"); }
  }
  // Pick a saved supplier → auto-fill the three fields (all still editable).
  function pickSupplier(id: string) {
    setSelectedSupplierId(id);
    const s = supplierList.find(x => String(x.id) === id);
    if (!s) return;
    setSupplierName(s.name);
    setSupplierBrand(s.brand || "");
    setSupplierAddress(s.address || "");
    setSupplierPhone(s.contact || "");
    setSupplierConcernedPerson(s.concernedPerson || "");
    setSupplierNtn(s.ntn || "");
    setSupplierStrn(s.strn || "");
    if (s.registered != null) setRegistered(s.registered);
  }
  // Save whatever's typed to the supplier directory (dedupes by name server-side).
  async function saveSupplier() {
    const name = supplierName.trim();
    if (!name) return;
    setSavingSupplier(true); setSupplierMsg("");
    try {
      const res = await fetch("/api/procurement/suppliers", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, brand: supplierBrand, address: supplierAddress, contact: supplierPhone,
          concernedPerson: supplierConcernedPerson, ntn: supplierNtn, strn: supplierStrn, registered,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Save failed");
      const s: Supplier = j.supplier;
      setSupplierList(list => [...list.filter(x => x.id !== s.id), s].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedSupplierId(String(s.id));
      setSupplierMsg(j.existed ? "Updated in list ✓" : "Saved to list ✓");
      setTimeout(() => setSupplierMsg(""), 2500);
    } catch (e) { setSupplierMsg(e instanceof Error ? e.message : "Save failed"); }
    finally { setSavingSupplier(false); }
  }
  function pickDemand(id: string) {
    setDemandId(id);
    const d = openDemands.find(x => String(x.id) === id);
    if (!d) return;
    setDemandNoManual(String(d.demandNo));   // auto-fill the ref, still editable
    const dItems = parseItems<DemandItem>(d.items);
    if (dItems.length) {
      setItems(dItems.map((it, i) => ({ srNo: i + 1, description: it.material, quantity: it.quantity, uom: "", rate: "", tax: String(PO_DEFAULT_TAX) })));
    }
  }
  function setItem(i: number, k: keyof PoItem, v: string) { setItems(l => l.map((it, idx) => idx === i ? { ...it, [k]: v } : it)); }
  function addRow() { setItems(l => [...l, blankItem(l.length + 1)]); }
  function removeRow(i: number) { setItems(l => l.filter((_, idx) => idx !== i).map((it, idx) => ({ ...it, srNo: idx + 1 }))); }

  async function save() {
    setBusy(true); setErr("");
    try {
      const clean = items.filter(it => it.description.trim());
      const res = await fetch(editId ? `/api/procurement/pos/${editId}` : "/api/procurement/pos", {
        method: editId ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          demandId: demandId || null, demandNo: demandNoManual, manualPoNo, date,
          supplierName, supplierBrand, supplierAddress, supplierPhone, supplierConcernedPerson,
          supplierNtn, supplierStrn, expectedDate, terms, orderPlacedBy, registered, items: clean,
          discountText: poDiscount,
        }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Save failed"); }
      setOpen(false); resetForm(); router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  }
  async function del(p: Po) {
    const label = docNoLabel(p.poNo, p.registered);
    const msg = p.registered === false
      ? `Delete PO #${label}? It moves to the Archive with its GRR(s), and can be restored from there.`
      : `Delete PO #${label}? It moves to the Archive and can be restored from there.`;
    if (!confirm(msg)) return;
    const res = await fetch(`/api/procurement/pos/${p.id}`, { method: "DELETE" });
    if (res.ok) { router.refresh(); return; }
    const j = await res.json().catch(() => ({}));
    alert(j.error || "Delete failed");
  }
  // ---- Unregistered-supplier yearly limit (per supplier, current FY) ----
  const fy = financialYear();
  // Amount already committed to an unregistered supplier this FY (excluding the
  // PO currently being edited so it doesn't count against itself).
  function unregUsed(name: string): number {
    const key = normSupplier(name);
    if (!key) return 0;
    return rows
      .filter(p => p.registered === false && p.id !== editId
        && normSupplier(p.supplierName) === key
        && (p.date || "").slice(0, 10) >= fy.start && (p.date || "").slice(0, 10) <= fy.end)
      .reduce((s, p) => s + poGrandTotal(parseItems<PoItem>(p.items), p.discount), 0);
  }
  const thisPoTotal = poGrandTotal(items, poWholeDiscount(items, poDiscount));
  const usedForForm = registered === false ? unregUsed(supplierName) : 0;
  const remainingForForm = UNREGISTERED_YEAR_LIMIT - usedForForm;
  const projected = usedForForm + thisPoTotal;
  const overLimit = registered === false && projected > UNREGISTERED_YEAR_LIMIT;

  // ---- Tax-status filter for the PO register (Registered / Unregistered lists) ----
  const counts = {
    all: datedRows.length,
    reg: datedRows.filter(p => p.registered === true).length,
    unreg: datedRows.filter(p => p.registered === false).length,
    unmarked: datedRows.filter(p => p.registered == null).length,
  };
  const taxRows = datedRows.filter(p =>
    taxFilter === "all" ? true
    : taxFilter === "reg" ? p.registered === true
    : taxFilter === "unreg" ? p.registered === false
    : p.registered == null);
  // A cancelled PO is only on the Cancelled tab (and All): it isn't waiting for goods or a GRR.
  const isCancelled = (p: Po) => p.status === "cancelled";
  const isPending = (p: Po) => !p.receivedAt && !isCancelled(p);
  const isReceived = (p: Po) => !!p.receivedAt && !isCancelled(p);
  const noGrr = (p: Po) => isReceived(p) && p.status !== "closed" && !(p.grrs?.length);
  const isPartial = (p: Po) => isReceived(p) && p.status === "partial";   // GRRs cover only part of the order
  const recvCounts = { all: taxRows.length, pending: taxRows.filter(isPending).length, received: taxRows.filter(isReceived).length, partial: taxRows.filter(isPartial).length, nogrr: taxRows.filter(noGrr).length, cancelled: taxRows.filter(isCancelled).length };
  const shownRows = taxRows.filter(p => recvTab === "all" ? true : recvTab === "pending" ? isPending(p) : recvTab === "received" ? isReceived(p) : recvTab === "partial" ? isPartial(p) : recvTab === "cancelled" ? isCancelled(p) : noGrr(p));

  async function restorePo(p: Po) {
    if (!confirm(`Restore PO #${docNoLabel(p.poNo, p.registered)}? It goes back to Pending, and its demand to Ordered.`)) return;
    const r = await fetch(`/api/procurement/pos/${p.id}/cancel`, { method: "DELETE" });
    if (!r.ok) { const j = await r.json().catch(() => ({})); alert(j.error || "Couldn't restore it."); return; }
    router.refresh();
  }

  async function undoReceived(p: Po) {
    if (!confirm(`Take PO #${docNoLabel(p.poNo, p.registered)} back to pending? (Only while no GRR has been made.)`)) return;
    const r = await fetch(`/api/procurement/pos/${p.id}/receive`, { method: "DELETE" });
    if (!r.ok) { const d = await r.json().catch(() => ({})); alert(d.error || "Couldn't change it."); return; }
    router.refresh();
  }

  // Search PO#, supplier, demand ref, order-placed-by and every line description.
  const qs = q.trim().toLowerCase();
  const found = !qs ? shownRows : shownRows.filter(p => {
    const its = parseItems<PoItem>(p.items);
    const hay = [
      `#${docNoLabel(p.poNo, p.registered)}`, String(p.poNo),
      p.demandNo != null ? `#${p.demandNo}` : "", p.supplierName, p.orderPlacedBy,
      ...(p.grrs ?? []).map(g => `#${g.label}`),
      ...its.map(it => it.description || it.item || ""),
    ].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(qs);
  });
  const listed = [...found].sort(PO_SORTS[sort]);
  // Green ▼ column filters (as the Tracker Sale Report): a tick list where values repeat, a search where they don't.
  const cf = useColumnFilters(listed, {
    poNo: { label: "PO #", kind: "search", get: p => `#${docNoLabel(p.poNo, p.registered)}` },
    demandNo: { label: "Demand #", kind: "search", get: p => (p.demandNo ? `#${p.demandNo}` : "") },
    grrCount: { label: "GRRs", kind: "list", get: p => String(p.grrs?.length ?? 0) },
    date: { label: "Date", kind: "search", get: p => fmtDate(p.date) },
    supplier: { label: "Supplier", kind: "list", get: p => p.supplierName },
    desc: { label: "Description", kind: "search", get: p => poNames(p) },
    delivery: { label: "Delivery", kind: "search", get: p => fmtDate(p.expectedDate) },
    tax: { label: "Tax status", kind: "list", get: p => (p.registered === true ? "Registered" : p.registered === false ? "Unregistered" : "") },
    status: { label: "Status", kind: "list", get: p => (p.status === "cancelled" ? "Cancelled" : p.status === "closed" ? "Closed" : p.receivedAt ? (p.status === "partial" ? "Partly received" : "Received") : "Pending") },
    grr: { label: "GRR", kind: "search", get: p => (p.grrs ?? []).map(g => `#${g.label}`) },
  });
  const shown = cf.rows;


  return (
    <div className="fade-up">
      <ReportExportControls range={reportRange} filename="po-register" sheet={{sheetName:"Purchase Orders", title:"PURCHASE ORDER REGISTER", headers:["Supplier","PO #","Demand #","Date","Delivery","Items","Total (Rs)","Status","GRR #","GRRs","Order placed by","Tax status"], colWidths:[34,12,12,14,14,10,18,20,22,8,24,18], rows:shown.map(p=>[p.supplierName,docNoLabel(p.poNo,p.registered),p.demandNo,fmtDate(p.date),fmtDate(p.expectedDate),parseItems<PoItem>(p.items).length,poGrandTotal(parseItems<PoItem>(p.items),p.discount),p.status==="cancelled"?`Cancelled ${fmtDate(String(p.cancelledAt??"").slice(0,10))}${p.cancelReason?" — "+p.cancelReason:""}`:p.status==="closed"?"Closed":p.receivedAt?`${p.status==="partial"?"Partly received":"Received"} ${fmtDate(String(p.receivedAt).slice(0,10))}`:"Pending",(p.grrs??[]).length?`${(p.grrs??[]).map(g=>g.label+(g.invoicePending?" (invoice pending)":"")).join(", ")}${p.status==="partial"?" · part done":""}`:"No GRR",(p.grrs??[]).length,p.orderPlacedBy,p.registered===true?"Registered":p.registered===false?"Unregistered":"Unmarked"])}} chips={<StatChip label="Purchase orders" value={shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`} />} search={<SearchBox width={270} value={q} onChange={setQ} placeholder="🔍  Search PO, supplier, item…" />} sort={<SortBy options={PO_SORT_OPTIONS} value={sort} onChange={setSort} minWidth={170} />} actions={canEdit ? (open ? <button onClick={() => setOpen(false)} className="btn btn-primary">✕ Close</button> : <>{taxFilter !== "unreg" && <button onClick={() => startCreate(true)} className="btn btn-primary">＋ Registered PO</button>}{taxFilter !== "reg" && <button onClick={() => startCreate(false)} className="btn" style={{ borderColor: "#9A3412", color: "#9A3412" }}>＋ Unregistered PO</button>}</>) : null} />
      <div className="no-print" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <div className="tabs" role="tablist" aria-label="Goods received">
          {([["all", "All"], ["pending", "Pending"], ["received", "Received"], ["partial", "Partly received"], ["nogrr", "Received · no GRR"], ["cancelled", "Cancelled"]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={recvTab === k} className={`tab${recvTab === k ? " active" : ""}`} onClick={() => setRecvTab(k)}
              title={k === "pending" ? "Goods not in yet" : k === "received" ? "Goods physically in — marked received; the GRR follows" : k === "partial" ? "GRRs so far cover only part of the order — the rest is still to come" : k === "nogrr" ? "Goods in, but no GRR made yet" : k === "cancelled" ? "Cancelled on the PO tab — nothing more will come against them" : "Every PO"}>
              {label} <span style={{ opacity: 0.8 }}>{recvCounts[k]}</span>
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <FilterTab label="All" n={counts.all} active={taxFilter === "all"} onClick={() => setTaxFilter("all")} />
          <FilterTab label="Registered" n={counts.reg} active={taxFilter === "reg"} onClick={() => setTaxFilter("reg")} color="#166534" />
          <FilterTab label="Unregistered" n={counts.unreg} active={taxFilter === "unreg"} onClick={() => setTaxFilter("unreg")} color="#9A3412" />
          {counts.unmarked > 0 && <FilterTab label="Unmarked" n={counts.unmarked} active={taxFilter === "unmarked"} onClick={() => setTaxFilter("unmarked")} color="#64748B" />}
        </div>
      </div>
      {taxFilter === "unreg" && (
        <div className="no-print"><UnregLimitChecker rows={rows} suppliers={supplierList} /></div>
      )}


      {open && canEdit && (
        <div className="card no-print" style={{ marginBottom: 18, padding: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 12 }}>
            {editId ? `✏️ Edit PO #${docNoLabel(editNo, registered)}` : `＋ New ${registered === false ? "Unregistered" : "Registered"} PO`}
          </div>
          {err && <div style={{ color: "#7C1F1F", fontSize: 13, marginBottom: 10 }}>{err}</div>}

          <SectionLabel>ORDER</SectionLabel>
          <div style={grid}>
            {registered === false && (
              <Field label="PO Number (leave blank to auto-number)">
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <input value={manualPoNo} onChange={e => setManualPoNo(e.target.value.replace(/[^0-9]/g, ""))} className="auth-input"
                    inputMode="numeric" placeholder="e.g. 10005" style={{ flex: 1 }} />
                  <span style={{ fontWeight: 800, color: "#9A3412", fontSize: 15 }}>u</span>
                </div>
              </Field>
            )}
            <Field label="From demand (optional)">
              <select value={demandId} onChange={e => pickDemand(e.target.value)} className="auth-input">
                <option value="">— None (standalone PO) —</option>
                {openDemands.map(d => <option key={d.id} value={d.id}>Demand #{d.demandNo}{d.demandBy ? ` · ${d.demandBy}` : ""}</option>)}
              </select>
            </Field>
            <Field label="Demand Form Ref No (or type manually)">
              <input value={demandNoManual} onChange={e => setDemandNoManual(e.target.value)} className="auth-input"
                inputMode="numeric" placeholder="e.g. 5012" />
            </Field>
            <Field label="Date"><input type="date" value={date} onChange={e => setDate(e.target.value)} className="auth-input" /></Field>
            <Field label="Delivery date"><input type="date" value={expectedDate} onChange={e => setExpectedDate(e.target.value)} className="auth-input" /></Field>
          </div>

          <SectionLabel>SUPPLIER (To:)</SectionLabel>
          <div style={grid}>
            <Field label="Pick a saved supplier (optional)">
              <select value={selectedSupplierId} onChange={e => pickSupplier(e.target.value)} className="auth-input">
                <option value="">— Choose saved / type below —</option>
                <optgroup label="Registered">
                  {supplierList.filter(s => s.registered === true).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
                <optgroup label="Unregistered">
                  {supplierList.filter(s => s.registered === false).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
                <optgroup label="Unmarked">
                  {supplierList.filter(s => s.registered == null).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              </select>
            </Field>
            <Field label="Supplier name">
              <input value={supplierName} onChange={e => { setSupplierName(e.target.value); setSelectedSupplierId(""); }} className="auth-input" />
            </Field>
            <Field label="Brand name">
              <input value={supplierBrand} onChange={e => setSupplierBrand(e.target.value)} className="auth-input" />
            </Field>
            <Field label="Address"><input value={supplierAddress} onChange={e => setSupplierAddress(e.target.value)} className="auth-input" /></Field>
            <Field label="Contact #"><input value={supplierPhone} onChange={e => setSupplierPhone(e.target.value)} className="auth-input" /></Field>
            <Field label="Concerned Person">
              <input value={supplierConcernedPerson} onChange={e => setSupplierConcernedPerson(e.target.value)} className="auth-input" />
            </Field>
            <Field label="NTN #"><input value={supplierNtn} onChange={e => setSupplierNtn(e.target.value)} className="auth-input" placeholder="e.g. 1234567-8" /></Field>
            <Field label="STRN #"><input value={supplierStrn} onChange={e => setSupplierStrn(e.target.value)} className="auth-input" placeholder="Sales-tax reg. no." /></Field>
          </div>

          {/* Tax status is fixed by the list this PO is being created in. */}
          <div style={{
            marginTop: 10, display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap",
            padding: "6px 12px", borderRadius: 8, fontSize: 12.5,
            background: registered === false ? "#fff7ed" : "#f0fdf4",
            border: `1px solid ${registered === false ? "#fed7aa" : "#bbf7d0"}`,
            color: registered === false ? "#9A3412" : "#166534",
          }}>
            <b>{registered === false ? "Unregistered list" : "Registered list"}</b>
            <span style={{ color: "var(--text3)" }}>
              {registered === false
                ? "— no sales-tax invoice · numbered 10000u series"
                : "— sales-tax invoice · numbered 10000 series"}
            </span>
          </div>

          {registered === false && supplierName.trim() && (
            <div style={{
              marginTop: 8, padding: "9px 12px", borderRadius: 8, fontSize: 12.5,
              background: overLimit ? "#fef2f2" : "#f0fdf4",
              border: `1px solid ${overLimit ? "#fecaca" : "#bbf7d0"}`,
              color: overLimit ? "#991B1B" : "#166534",
            }}>
              <b>Unregistered limit · FY {fy.label}</b> — used Rs {usedForForm.toLocaleString("en-US")} of {UNREGISTERED_YEAR_LIMIT.toLocaleString("en-US")} with <b>{supplierName.trim()}</b>.
              {" "}This PO Rs {thisPoTotal.toLocaleString("en-US")} → {remainingForForm > 0
                ? <>Rs {Math.max(0, remainingForForm).toLocaleString("en-US")} left {overLimit && <b>· this order exceeds the limit by Rs {(projected - UNREGISTERED_YEAR_LIMIT).toLocaleString("en-US")}</b>}</>
                : <b>limit already reached</b>}
            </div>
          )}
          <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {canSuppliers && <button type="button" onClick={saveSupplier} disabled={savingSupplier || !supplierName.trim()} className="btn btn-sm">
              {savingSupplier ? "Saving…" : "＋ Save this supplier to the list"}
            </button>}
            {selectedSupplierId && canSuppliers && (
              <button type="button" onClick={deleteSupplier} className="btn btn-sm" style={{ color: "#A32D2D" }}>
                🗑 Remove from list
              </button>
            )}
            {supplierMsg && <span style={{ fontSize: 12, color: supplierMsg.includes("✓") ? "#166534" : "#7C1F1F", fontWeight: 600 }}>{supplierMsg}</span>}
            <span style={{ fontSize: 11.5, color: "var(--text3)" }}>Pick from the list to auto-fill, or just type — saving is optional.</span>
          </div>

          <SectionLabel>ITEMS <span style={{ fontWeight: 400, color: "var(--text3)" }}>· Gross, Tax Value &amp; Net Value are calculated automatically (default tax {PO_DEFAULT_TAX}%) · Discount comes off the Net Value: type Rs (500) or a percent (5%) — per line, or on the whole PO under the lines</span></SectionLabel>
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", minWidth: 860 }}>
              <thead>
                <tr>
                  <th style={{ width: 40 }}>S.No</th><th style={{ minWidth: 180 }}>Description</th>
                  <th style={{ width: 70 }}>Qty</th><th style={{ width: 70 }}>UOM</th>
                  <th style={{ width: 90 }}>Rate</th><th style={{ width: 100 }}>Gross</th>
                  <th style={{ width: 64 }}>Tax %</th><th style={{ width: 100 }}>Tax Value</th>
                  <th style={{ width: 110 }}>Net Value</th><th style={{ width: 100 }}>Discount</th><th style={{ width: 34 }}></th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => {
                  const { gross, taxValue, net, discount, discountPct } = poLineMoney(it);
                  return (
                    <tr key={i}>
                      <td style={{ textAlign: "center", color: "var(--text3)" }}>{it.srNo}</td>
                      <td><input value={it.description} onChange={e => setItem(i, "description", e.target.value)} className="auth-input" style={cellInput} /></td>
                      <td><input value={it.quantity} onChange={e => setItem(i, "quantity", e.target.value)} className="auth-input" style={numInput} inputMode="decimal" /></td>
                      <td><input value={it.uom} onChange={e => setItem(i, "uom", e.target.value)} className="auth-input" style={numInput} placeholder="pcs" /></td>
                      <td><input value={it.rate} onChange={e => setItem(i, "rate", e.target.value)} className="auth-input" style={numInput} inputMode="decimal" /></td>
                      <td style={calcCell}>{fmtMoney(gross) || "—"}</td>
                      <td><input value={it.tax} onChange={e => setItem(i, "tax", e.target.value)} className="auth-input" style={numInput} inputMode="decimal" /></td>
                      <td style={calcCell}>{fmtMoney(taxValue) || "—"}</td>
                      <td style={{ ...calcCell, fontWeight: 700 }}>{fmtMoney(net) || "—"}</td>
                      <td>
                        <input value={it.discount ?? ""} onChange={e => setItem(i, "discount", e.target.value)} className="auth-input" style={numInput} placeholder="0 or 5%" title="Rs off this line, or a percent of its Net Value (e.g. 5%)" />
                        {discountPct != null && discount > 0 && <div style={{ fontSize: 10.5, color: "var(--text3)", textAlign: "right", marginTop: 1 }}>Rs {fmtMoney(discount)}</div>}
                      </td>
                      <td style={{ textAlign: "center" }}><button onClick={() => removeRow(i)} style={{ background: "none", border: "none", color: "#A32D2D", cursor: "pointer", fontSize: 16 }}>✕</button></td>
                    </tr>
                  );
                })}
              </tbody>
              {(() => {
                const t = items.reduce((a, it) => { const m = poLineMoney(it); a.net += m.net; a.discount += m.discount; return a; }, { net: 0, discount: 0 });
                if (!t.net) return null;
                const whole = poWholeDiscount(items, poDiscount);
                const wholePct = poDiscountInput(poDiscount).pct;
                const after = t.net - t.discount - whole;
                return (
                  <tfoot>
                    <tr>
                      <td colSpan={8} style={{ textAlign: "right", fontWeight: 700 }}>Total</td>
                      <td style={{ ...calcCell, fontWeight: 700 }}>{fmtMoney(t.net, false)}</td>
                      <td style={calcCell}>{t.discount ? fmtMoney(t.discount) : "—"}</td>
                      <td></td>
                    </tr>
                    <tr>
                      <td colSpan={9} style={{ textAlign: "right", fontWeight: 700 }}>
                        Discount on whole PO
                        <div style={{ fontWeight: 400, fontSize: 11, color: "var(--text3)" }}>Rs off the total, or a percent of it (5%)</div>
                      </td>
                      <td>
                        <input value={poDiscount} onChange={e => setPoDiscount(e.target.value)} className="auth-input" style={numInput} placeholder="0 or 5%" title="Rs off the whole PO, or a percent of the lines' total after their own discounts (e.g. 5%)" />
                        {wholePct != null && whole > 0 && <div style={{ fontSize: 10.5, color: "var(--text3)", textAlign: "right", marginTop: 1 }}>Rs {fmtMoney(whole)}</div>}
                      </td>
                      <td></td>
                    </tr>
                    {(t.discount > 0 || whole > 0) && (
                      <tr>
                        <td colSpan={8} style={{ textAlign: "right", fontWeight: 700 }}>Total after discount</td>
                        <td colSpan={2} style={{ ...calcCell, fontWeight: 800, color: "var(--text)" }}>Rs {fmtMoney(after, false)}</td>
                        <td></td>
                      </tr>
                    )}
                  </tfoot>
                );
              })()}
            </table>
          </div>
          <button onClick={addRow} className="btn btn-sm" style={{ marginTop: 8 }}>＋ Add row</button>

          <SectionLabel>TERMS &amp; SIGN-OFF</SectionLabel>
          <div style={{ marginBottom: 12 }}>
            <Field label="Terms & Conditions — one per line, numbered automatically">
              <textarea value={terms} onChange={e => setTerms(e.target.value)} className="auth-input" rows={5} />
            </Field>
          </div>
          <div style={grid}>
            <Field label="Order placed by"><input value={orderPlacedBy} onChange={e => setOrderPlacedBy(e.target.value)} className="auth-input" /></Field>
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            <button onClick={save} disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save PO"}</button>
            <button onClick={() => setOpen(false)} className="btn">Cancel</button>
          </div>
        </div>
      )}

      {cf.chips}
      {cf.modal}
      <div className="card fit-card fit-wide">
        <table className="m-cards mt-6">
          {/* PO #, Demand #, GRRs, Date, Delivery, Description, Supplier, Items, Tax status, Status, GRR, Actions */}
          <colgroup>{[6, 6, 4.5, 7.5, 7.5, 16, 13, 4.5, 8, 9, 7, 11].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
          <thead>
            <tr><th>PO # {cf.head("poNo")}</th><th>Demand # {cf.head("demandNo")}</th><th title="How many GRRs were made against the PO">GRRs {cf.head("grrCount")}</th><th>Date {cf.head("date")}</th><th>Delivery {cf.head("delivery")}</th><th>Description {cf.head("desc")}</th><th>Supplier {cf.head("supplier")}</th><th className="num">Items</th><th>Tax status {cf.head("tax")}</th><th>Status {cf.head("status")}</th><th>GRR {cf.head("grr")}</th><th className="no-print" style={{ textAlign: "right" }}>Actions</th></tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={12} style={{ textAlign: "center", padding: 24, color: "var(--text3)" }}>{cf.active ? "No purchase orders match the column filters." : qs ? "No purchase orders match your search." : recvTab === "pending" ? "Nothing pending — every PO here is received." : recvTab === "received" ? "No PO marked received yet." : recvTab === "partial" ? "No PO is partly received." : recvTab === "nogrr" ? "Every received PO has its GRR." : recvTab === "cancelled" ? "No cancelled POs." : `No purchase orders${taxFilter !== "all" ? " in this list" : ""} yet.`}</td></tr>
            ) : shown.map(p => (
              <tr
                key={p.id}
                onClick={() => router.push(`/procurement/po/${p.id}`)}
                style={{ cursor: "pointer" }}
                title="Tap to view / print this PO"
              >
                <td style={{ fontWeight: 700, color: "var(--brand)" }}>#{docNoLabel(p.poNo, p.registered)}</td>
                <td>{p.demandNo ? `#${p.demandNo}` : "—"}</td>
                <td><CountCell n={p.grrs?.length ?? 0} /></td>
                <td>{fmtDate(p.date)}</td>
                <td>{fmtDate(p.expectedDate)}</td>
                <DescCell names={poNames(p)} />
                <td>
                  <div>{p.supplierName || "—"}</div>
                  {(p.supplierNtn || p.supplierStrn) && (
                    <div style={{ fontSize: 10.5, color: "var(--text3)", marginTop: 1 }}>
                      {p.supplierNtn ? `NTN ${p.supplierNtn}` : ""}
                      {p.supplierNtn && p.supplierStrn ? " · " : ""}
                      {p.supplierStrn ? `STRN ${p.supplierStrn}` : ""}
                    </div>
                  )}
                </td>
                <td className="num">{parseItems<PoItem>(p.items).length}</td>
                <td><TaxCell p={p} /></td>
                <td onClick={e => e.stopPropagation()}><ReceiveCell p={p} canReceive={canReceive} canCancel={canCancel} onMark={() => setMarking(p)} onUndo={() => undoReceived(p)} onRestore={() => restorePo(p)} /></td>
                <td onClick={e => e.stopPropagation()}><GrrCell p={p} range={reportRange} /></td>
                <td className="no-print" style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                  <Link href={`/procurement/po/${p.id}`} className="btn btn-xs" style={{ marginRight: 4 }}>View</Link>
                  {canEdit && <button onClick={() => openEdit(p)} className="btn btn-xs" style={{ marginRight: 4 }}>Edit</button>}
                  {canCancel && p.status === "open" && !p.receivedAt && !(p.grrs?.length) && <button onClick={() => setCancelling(p)} className="btn btn-xs" style={{ marginRight: 4, color: "#B45309" }} title="Nothing will come against this PO — mark it cancelled (it stays on the list)">Cancel</button>}
                  {canDelete && <button onClick={() => del(p)} className="btn btn-xs btn-restricted">Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cancelling && <CancelPo p={cancelling} onClose={() => setCancelling(null)} onSaved={() => { setCancelling(null); router.refresh(); }} />}
      {marking && <MarkReceived p={marking} onClose={() => setMarking(null)} onSaved={() => { setMarking(null); router.refresh(); }} />}
    </div>
  );
}

// How many GRRs were made against it. One is the norm and shows plain; two or more stand out in green
// ("2 GRRs") so they're easy to spot; none shows a grey 0.
function CountCell({ n }: { n: number }) {
  if (n >= 2) return <span title={`${n} GRRs made against it`} style={{ padding: "2px 9px", borderRadius: 999, background: "#dcf5dc", color: "#15803D", border: "1.5px solid #15803D", fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>{n} GRRs</span>;
  return <span style={{ color: n ? "var(--text2)" : "var(--text3)", fontWeight: 600 }}>{n}</span>;
}

// A date shown under a PO / GRR number when it falls outside the From / To picked above the list — the
// document belongs to this row but isn't counted in the other tab for these dates.
function OutsideDate({ date, range }: { date?: string; range: { from: string; to: string } }) {
  if (!date || inReportRange(date, range.from, range.to)) return null;
  return <div title="Outside the dates picked" style={{ fontSize: 10.5, fontWeight: 700, color: "#B45309", whiteSpace: "nowrap" }}>{fmtDate(date)}</div>;
}

// The GRR(s) made against a PO, each opening its GRR (its date under it when outside the dates picked), with "invoice pending" under one still waiting for the
// supplier's invoice number and "part done" while the PO isn't fully received. With none: "No GRR" — red once
// the goods are marked received (the GRR is overdue), quiet grey while the PO is still pending.
function GrrCell({ p, range }: { p: Po; range: { from: string; to: string } }) {
  const grrs = p.grrs ?? [];
  const pill: React.CSSProperties = { padding: "2px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" };
  if (!grrs.length && p.status === "cancelled") return <span style={{ color: "var(--text3)" }} title="The PO is cancelled — no GRR will come">—</span>;
  if (!grrs.length) {
    return p.receivedAt && p.status !== "closed"
      ? <span style={{ ...pill, background: "#fde8e8", color: "#B91C1C" }} title="Goods received, but no GRR made yet">No GRR</span>
      : <span style={{ color: "var(--text3)", fontSize: 12 }} title={p.status === "closed" ? "Closed without a GRR" : "No GRR yet — the goods aren't in"}>No GRR</span>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
      <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        {grrs.map(g => (
          <span key={g.id}>
            <Link href={`/procurement/grn/${g.id}`} title={g.invoicePending ? "Open this GRR — its invoice is pending" : "Open this GRR"}
              style={{ color: g.invoicePending ? "#B45309" : "#15803D", fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>#{g.label}</Link>
            <OutsideDate date={g.date} range={range} />
          </span>
        ))}
      </span>
      {grrs.some(g => g.invoicePending) && <span style={{ fontSize: 10.5, fontWeight: 700, color: "#B45309" }}>invoice pending</span>}
      {p.status === "partial" && <span style={{ fontSize: 10.5, fontWeight: 700, color: "#B45309" }}>part done</span>}
    </div>
  );
}

// The status as a button: Pending → Mark received (the goods are physically in; the GRR follows). Once marked,
// the date.
function ReceiveCell({ p, canReceive, canCancel, onMark, onUndo, onRestore }: { p: Po; canReceive: boolean; canCancel: boolean; onMark: () => void; onUndo: () => void; onRestore: () => void }) {
  if (p.status === "closed") return <StatusBadge status="closed" />;
  const pill: React.CSSProperties = { padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", border: "1.5px solid" };
  // Cancelled: a red pill with the date (who and why in its tooltip, the reason underneath); clicking it restores the PO.
  if (p.status === "cancelled") {
    const label = <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1.25 }}><span>✕ Cancelled</span>{p.cancelledAt && <span>{fmtDate(String(p.cancelledAt).slice(0, 10))}</span>}</span>;
    const tip = [p.cancelledBy ? `Cancelled by ${p.cancelledBy}` : "", p.cancelReason ? `Reason: ${p.cancelReason}` : ""].filter(Boolean).join(" · ");
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
        {canCancel
          ? <button type="button" onClick={onRestore} title={`${tip ? tip + ". " : ""}Click to restore it.`}
              style={{ ...pill, cursor: "pointer", background: "#fde8e8", color: "#B91C1C", borderColor: "#B91C1C", borderRadius: 10 }}>{label}</button>
          : <span title={tip || undefined} style={{ ...pill, display: "inline-block", background: "#fde8e8", color: "#B91C1C", borderColor: "transparent", borderRadius: 10 }}>{label}</span>}
        {p.cancelReason && <span style={{ fontSize: 10.5, color: "var(--text3)", paddingLeft: 4, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.cancelReason}>{p.cancelReason}</span>}
      </div>
    );
  }
  if (!p.receivedAt) {
    return canReceive
      ? <button type="button" onClick={onMark} title="The goods have arrived — mark this PO received, then its GRR can be made"
          style={{ ...pill, cursor: "pointer", background: "#e0f2fe", color: "#185FA5", borderColor: "#185FA5", whiteSpace: "normal", borderRadius: 10, lineHeight: 1.25 }}>Pending · Mark received</button>
      : <span style={{ ...pill, background: "#e0f2fe", color: "#185FA5", borderColor: "transparent" }}>Pending</span>;
  }
  // Partly received: the GRRs so far cover only part of what was ordered — amber, until the rest comes in.
  if (p.status === "partial") {
    return (
      <span title={`Goods arrived ${fmtDate(String(p.receivedAt).slice(0, 10))}${p.receivedBy ? ` (marked by ${p.receivedBy})` : ""} — the GRRs so far cover only part of the order; the rest is still to come.`}
        style={{ ...pill, display: "inline-block", background: "#fef3c7", color: "#B45309", borderColor: "transparent", borderRadius: 10 }}>
        <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1.25 }}><span>◐ Partly received</span><span>{fmtDate(String(p.receivedAt).slice(0, 10))}</span></span>
      </span>
    );
  }
  const label = <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1.25 }}><span>✓ Received</span><span>{fmtDate(String(p.receivedAt).slice(0, 10))}</span></span>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
      {canReceive && p.status === "open"
        ? <button type="button" onClick={onUndo} title={`Marked by ${p.receivedBy || "—"}. Click to take it back to pending (only while no GRR is made).`}
            style={{ ...pill, cursor: "pointer", background: "#dcf5dc", color: "#15803D", borderColor: "#15803D", borderRadius: 10 }}>{label}</button>
        : <span title={p.receivedBy ? `Marked by ${p.receivedBy}` : undefined} style={{ ...pill, display: "inline-block", background: "#dcf5dc", color: "#15803D", borderColor: "transparent", borderRadius: 10 }}>{label}</span>}
    </div>
  );
}

function CancelPo({ p, onClose, onSaved }: { p: Po; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const label = docNoLabel(p.poNo, p.registered);
  async function save() {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/procurement/pos/${p.id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't cancel it.");
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't cancel it."); setBusy(false); }
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={`Cancel PO #${label}`} onClick={onClose} className="no-print"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "min(440px, 100%)", padding: 18 }}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Cancel PO #{label}</div>
        <div style={{ fontSize: 12.5, color: "var(--text2)", marginBottom: 12 }}>{[p.supplierName, p.demandNo != null ? `Demand #${p.demandNo}` : ""].filter(Boolean).join(" · ")}{p.date ? ` · ${fmtDate(String(p.date).slice(0, 10))}` : ""}</div>
        <label><span className="auth-field-label">Reason (optional)</span>
          <input className="auth-input" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder="e.g. supplier can't deliver, ordered elsewhere" autoFocus
            onKeyDown={e => { if (e.key === "Enter" && !busy) save(); }} />
        </label>
        {err && <div style={{ color: "#B91C1C", fontSize: 13, marginTop: 8 }}>{err}</div>}
        <p style={{ fontSize: 12, color: "var(--text3)", margin: "8px 0 0" }}>It stays on the list under Cancelled and can&apos;t be marked received or put on a GRR. {p.demandNo != null ? "Its demand goes back to Open, so a new PO can be made for it or the demand cancelled. " : ""}You can restore it later.</p>
        <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose} disabled={busy}>Keep it</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Cancelling…" : "Cancel PO"}</button>
        </div>
      </div>
    </div>
  );
}

function MarkReceived({ p, onClose, onSaved }: { p: Po; onClose: () => void; onSaved: () => void }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const items = parseItems<PoItem>(p.items).filter(it => (it.description || it.item || "").trim());
  async function save() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/procurement/pos/${p.id}/receive`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date }) });
    setBusy(false);
    if (r.ok) { onSaved(); return; }
    const d = await r.json().catch(() => ({})); setErr(d.error || "Couldn't save.");
  }
  return (
    <div onClick={onClose} className="no-print" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} className="card" role="dialog" aria-label="Mark received" style={{ maxWidth: 460, width: "100%", padding: 20 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>Mark PO #{docNoLabel(p.poNo, p.registered)} received</div>
        <div style={{ fontSize: 13, color: "var(--text2)", marginTop: 2 }}>{p.supplierName || "—"}</div>
        {items.length > 0 && <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 12.5, color: "var(--text2)" }}>
          {items.slice(0, 6).map(it => <li key={it.srNo}>{it.description || it.item}{it.quantity ? ` — ${it.quantity}${it.uom ? " " + it.uom : ""}` : ""}</li>)}
          {items.length > 6 && <li>and {items.length - 6} more</li>}
        </ul>}
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--text2)", marginTop: 12 }}>
          Goods arrived on
          <input type="date" className="auth-input" value={date} max={today} min={String(p.date).slice(0, 10)} onChange={e => setDate(e.target.value)} />
        </label>
        <p style={{ fontSize: 12, color: "var(--text3)", margin: "8px 0 0" }}>The PO moves to Received and shows up on a new GRR, where the store checks and counts the goods.</p>
        {err && <p role="alert" style={{ color: "#B91C1C", fontSize: 13, margin: "8px 0 0" }}>{err}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button className="btn btn-primary" disabled={busy || !date} onClick={save}>{busy ? "Saving…" : "✓ Mark received"}</button>
          <button className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// Tax-status badge. A PO's list is fixed at creation (it drives the number),
// so this is a read-only label — there's no in-place toggle anymore.
function TaxCell({ p }: { p: Po }) {
  const badge = p.registered === true
    ? { t: "Registered", fg: "#166534", bg: "#dcfce7" }
    : p.registered === false
      ? { t: "Unregistered", fg: "#9A3412", bg: "#ffedd5" }
      : { t: "—", fg: "#64748B", bg: "#f1f5f9" };
  return (
    <span style={{ padding: "2px 8px", borderRadius: 999, background: badge.bg, color: badge.fg, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>{badge.t}</span>
  );
}

// Search a supplier and see how much of its Rs 75,000 unregistered allowance is
// still free this financial year — so you can decide, before raising the order,
// whether it should go in the Unregistered list or the Registered one.
function UnregLimitChecker({ rows, suppliers }: { rows: Po[]; suppliers: Supplier[] }) {
  const [q, setQ] = usePageState("limitQ", "");
  const fy = financialYear();

  // Names to suggest: every supplier that has an unregistered PO this year, plus
  // the saved directory (so a brand-new supplier can be checked too).
  const names = useMemo(() => {
    const set = new Set<string>();
    for (const p of rows) if (p.registered === false && p.supplierName) set.add(p.supplierName.trim());
    for (const s of suppliers) if (s.name) set.add(s.name.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows, suppliers]);

  const key = normSupplier(q);
  const matches = key
    ? rows.filter(p => p.registered === false
        && normSupplier(p.supplierName) === key
        && (p.date || "").slice(0, 10) >= fy.start && (p.date || "").slice(0, 10) <= fy.end)
    : [];
  const used = matches.reduce((s, p) => s + poGrandTotal(parseItems<PoItem>(p.items), p.discount), 0);
  const remaining = Math.max(0, UNREGISTERED_YEAR_LIMIT - used);
  const pct = Math.min(100, (used / UNREGISTERED_YEAR_LIMIT) * 100);
  const over = used >= UNREGISTERED_YEAR_LIMIT;
  const near = !over && pct >= 70;
  const barColor = over ? "#DC2626" : near ? "#D97706" : "#16A34A";
  const show = key.length > 0;

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, background: "#fffdf8" }}>
      <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 2 }}>Check unregistered limit</div>
      <div style={{ fontSize: 11.5, color: "var(--text3)", marginBottom: 10 }}>
        Cap <b>Rs {UNREGISTERED_YEAR_LIMIT.toLocaleString("en-US")}</b> per supplier · financial year {fy.label}. Search a supplier to see what&apos;s left before choosing the list.
      </div>
      <input
        value={q} onChange={e => setQ(e.target.value)} list="unreg-supplier-names"
        placeholder="Type or pick a supplier…" className="auth-input" style={{ maxWidth: 380 }}
      />
      <datalist id="unreg-supplier-names">
        {names.map(n => <option key={n} value={n} />)}
      </datalist>

      {show && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 5, flexWrap: "wrap", gap: 6 }}>
            <span>Used <b>Rs {used.toLocaleString("en-US")}</b> of {UNREGISTERED_YEAR_LIMIT.toLocaleString("en-US")} · {matches.length} order{matches.length === 1 ? "" : "s"}</span>
            <span style={{ fontWeight: 800, color: barColor }}>Rs {remaining.toLocaleString("en-US")} left</span>
          </div>
          <div style={{ height: 8, borderRadius: 999, background: "#eee", overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: barColor, transition: "width .2s" }} />
          </div>
          <div style={{ marginTop: 8, fontSize: 12.5, color: over ? "#991B1B" : near ? "#92400E" : "#166534", fontWeight: 600 }}>
            {over
              ? "Limit reached — raise any new order for this supplier in the Registered list."
              : used === 0
                ? "No unregistered purchases yet this year — the full allowance is available."
                : `Rs ${remaining.toLocaleString("en-US")} still available. If your order exceeds that, use the Registered list.`}
          </div>
        </div>
      )}
    </div>
  );
}

// Tax-status filter pill above the PO register.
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

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", margin: "14px 0 6px", letterSpacing: 0.4 }}>{children}</div>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label><span className="auth-field-label">{label}</span>{children}</label>;
}
function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { fg: string; bg: string; label: string }> = {
    open: { fg: "#185FA5", bg: "#e0f2fe", label: "Open" },
    partial: { fg: "#B45309", bg: "#fef3c7", label: "Partially Received" },
    received: { fg: "#15803D", bg: "#dcf5dc", label: "Received" },
    closed: { fg: "#475569", bg: "#e2e8f0", label: "Closed" },
  };
  const c = map[status] || map.open;
  return <span style={{ padding: "2px 10px", borderRadius: 999, background: c.bg, color: c.fg, fontSize: 11, fontWeight: 700 }}>{c.label}</span>;
}
const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 };
const cellInput: React.CSSProperties = { width: "100%", minWidth: 90 };
const numInput: React.CSSProperties = { width: "100%", minWidth: 50, textAlign: "right" };
const calcCell: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--text2)", whiteSpace: "nowrap", paddingRight: 6 };
