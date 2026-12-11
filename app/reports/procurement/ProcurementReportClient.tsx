"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { usePageState } from "@/lib/usePageState";
import { fmtDate, type InspectionResult } from "@/lib/procurement";
import QcBadge, { qcText } from "@/components/procurement/QcBadge";
import { useColumnFilters } from "@/components/ColumnFilter";
import { downloadWorkbookXlsx } from "@/lib/xlsx";
import { StatChip } from "@/components/ReportExportControls";
import { PhoneFilters, SearchBox, SortBy, type SortOption } from "@/components/ListControls";
import { cmpText } from "@/lib/listTools";

import PrintLandscape from "@/components/PrintLandscape";

// A GRR that received a PO line — id (to open it), display number, date, gate pass, invoice.
export interface GrrRef { id: number; label: string; date: string; gatePass: string; invNo: string; dcNo: string; qc: InspectionResult; invoicePending: boolean }

// One traced line: a PO item with its demand, PO, GRR(s) and received status; or a demand item no PO was
// made against ("nopo"); or an item of a GRR made without a PO.
export interface MasterRow {
  description: string;
  supplier: string;
  demandNo: string;         // "" when the PO was standalone
  demandId: number | null;  // to open the demand (null when typed by hand)
  demandDate: string;       // "" when not known
  poNo: string;             // with "u" suffix for unregistered; "" when no PO
  poId: number | null;      // to open the PO
  poDate: string;
  grns: GrrRef[];           // the GRR(s) that received this line
  status: "received" | "partial" | "none" | "nopo" | "cancelled";
  cancelNote?: string;      // a cancelled demand or PO: when, by whom, why
  deletedPo?: { label: string; detail: string };   // a "nopo" demand whose PO the Activity Log shows deleted
  date: string;             // the row's date for sorting: the PO's, else the demand's or GRR's
}

const STATUS_META = {
  received: { label: "Received", fg: "#15803D", bg: "#dcf5dc" },
  partial: { label: "Partially received", fg: "#B45309", bg: "#fef3c7" },
  none: { label: "Not received", fg: "#B91C1C", bg: "#fde8e8" },
  nopo: { label: "No PO yet", fg: "#6D28D9", bg: "#ede9fe" },
  cancelled: { label: "Cancelled", fg: "#475569", bg: "#e2e8f0" },
} as const;

type Filter = "all" | "nopo" | "none" | "partial" | "received" | "invoice" | "cancelled";
// Lists of numbers typed with "/" or "," between them (DC 1224876/1224880/…) may wrap after a separator
// rather than in the middle of a number: a zero-width space after each one gives the line a place to break.
const breakable = (t: string) => t.replace(/([/,])(?=\S)/g, "$1\u200B");
const invoicePending = (r: MasterRow) => r.grns.some(g => g.invoicePending);

// "default" keeps the order the page sends (newest PO first, then PO number, then line order).
type RowSort = "default" | "oldest" | "item" | "supplier" | "po" | "status";
const SORT_OPTIONS: SortOption<RowSort>[] = [
  { value: "default", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "item", label: "Description" },
  { value: "supplier", label: "Supplier" },
  { value: "po", label: "PO #" },
  { value: "status", label: "Received status" },
];
const STATUS_ORDER = { nopo: 0, none: 1, partial: 2, received: 3, cancelled: 4 } as const;
const SORTS: Record<RowSort, (a: MasterRow, b: MasterRow) => number> = {
  default: () => 0,
  oldest: (a, b) => (a.date || "").localeCompare(b.date || ""),
  item: (a, b) => cmpText(a.description, b.description),
  supplier: (a, b) => cmpText(a.supplier, b.supplier),
  po: (a, b) => cmpText(a.poNo, b.poNo),
  status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
};

export default function ProcurementReportClient({ rows, from, to }: { rows: MasterRow[]; from: string; to: string }) {
  const router = useRouter();
  // A date takes effect as soon as it's picked; with none in the address the page shows this month.
  const setRange = (patch: { from?: string; to?: string }) => {
    const p = new URLSearchParams({ from: patch.from ?? from, to: patch.to ?? to });
    router.push(`?${p.toString()}`, { scroll: false });
  };
  const [filter, setFilter] = usePageState<Filter>("filter", "all");
  const [supplierFilter, setSupplierFilter] = usePageState("supplier", "");
  const [q, setQ] = usePageState("q", "");
  const [sort, setSort] = usePageState<RowSort>("sort", "default");

  const counts = useMemo(() => ({
    all: rows.length,
    nopo: rows.filter(r => r.status === "nopo").length,
    none: rows.filter(r => r.status === "none").length,
    partial: rows.filter(r => r.status === "partial").length,
    received: rows.filter(r => r.status === "received").length,
    invoice: rows.filter(invoicePending).length,
    cancelled: rows.filter(r => r.status === "cancelled").length,
  }), [rows]);

  const suppliers = useMemo(
    () => [...new Set(rows.map(r => r.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );

  const listed = useMemo(() => rows.filter(r => {
    if (filter === "invoice" ? !invoicePending(r) : filter !== "all" && r.status !== filter) return false;
    if (supplierFilter && r.supplier !== supplierFilter) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    const grrHay = r.grns.map(g => `${g.label} ${g.gatePass} ${g.invNo} ${g.dcNo} ${qcText(g.qc)}${g.invoicePending ? " invoice pending" : ""}`).join(" ");
    return `${r.description} ${r.supplier} ${r.demandNo} ${r.poNo} ${grrHay} ${r.cancelNote ?? ""}`.toLowerCase().includes(s);
  }).sort(SORTS[sort]), [rows, filter, supplierFilter, q, sort]);
  // Green ▼ column filters (as the Tracker Sale Report): a tick list where values repeat, a search where they don't.
  const cf = useColumnFilters(listed, {
    description: { label: "Description", kind: "search", get: r => r.description },
    supplier: { label: "Supplier", kind: "list", get: r => r.supplier },
    demandNo: { label: "Demand #", kind: "search", get: r => (r.demandNo ? `#${r.demandNo}` : "") },
    poNo: { label: "PO #", kind: "search", get: r => (r.poNo ? `#${r.poNo}` : r.status === "nopo" ? (r.deletedPo ? r.deletedPo.label : "No PO") : r.status === "cancelled" ? "Cancelled" : "") },
    grr: { label: "GRR #", kind: "search", get: r => (r.grns.length ? r.grns.map(g => `#${g.label}`) : r.poId != null ? "No GRR" : "") },
    gatePass: { label: "Gate Pass No", kind: "search", get: r => r.grns.map(g => g.gatePass) },
    invNo: { label: "Invoice No", kind: "search", get: r => r.grns.map(g => (g.invoicePending ? "Pending" : g.invNo)) },
    dcNo: { label: "DC No", kind: "search", get: r => r.grns.map(g => g.dcNo) },
    qc: { label: "QC", kind: "list", get: r => r.grns.map(g => qcText(g.qc)) },
    status: { label: "Status", kind: "list", get: r => STATUS_META[r.status].label },
  });
  const shown = cf.rows;

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const meta = { code: "PUR/QR/008", issue: "01", date: from === to ? fmtDate(from) : fmtDate(from) + " to " + fmtDate(to) };
  const company = { name: "SUPREME ART PRIVATE LIMITED" };
  async function exportXlsx() {
    setExporting(true); setExportError("");
    try {
    await downloadWorkbookXlsx({
      filename: `procurement-master_${from}_to_${to}`,
      sheets: [{
        sheetName: "Master Report",
        title: "PROCUREMENT MASTER REPORT",
        letterhead: { ...meta, company, logoUrl: "/logo-urdu.png" },
        headers: ["Description", "Supplier", "Demand No", "Demand Date", "PO No", "PO Date", "GRR No", "GRR Date", "Gate Pass No", "Invoice No", "DC No", "QC", "Status"],
        rows: shown.map(r => [
          r.description, r.supplier, r.demandNo, r.demandDate ? fmtDate(r.demandDate) : "", r.poNo || (r.status === "nopo" ? (r.deletedPo ? r.deletedPo.label : "No PO") : r.status === "cancelled" ? "Cancelled" : ""), r.poDate ? fmtDate(r.poDate) : "",
          r.grns.map(g => g.label).join(", "),
          r.grns.map(g => fmtDate(g.date)).join(", "),
          r.grns.map(g => g.gatePass).filter(Boolean).join(", "),
          r.grns.map(g => g.invoicePending ? `${g.label}: pending` : g.invNo).join(", "),
          r.grns.map(g => g.dcNo).filter(Boolean).join(", "),
          r.grns.map(g => qcText(g.qc)).join(", "),
          r.cancelNote ?? STATUS_META[r.status].label,
        ]),
        colWidths: [34, 26, 11, 12, 10, 12, 14, 12, 16, 16, 18, 10, 16],
        freezeCols: 1,
      }],
    });
    } catch (error) { setExportError(error instanceof Error ? error.message : "Export failed. Please try again."); }
    finally { setExporting(false); }
  }

  const FILTERS: { key: Filter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "nopo", label: "No PO yet" },
    { key: "none", label: "Not received" },
    { key: "partial", label: "Partially received" },
    { key: "received", label: "Received" },
    { key: "invoice", label: "Invoice pending" },
    { key: "cancelled", label: "Cancelled" },
  ];

  return (
    <div className="fade-up procurement-master">
      <PrintLandscape />
      <div className="master-letterhead">
        <div className="master-company">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className="master-logo"><img src="/logo-urdu.png" alt="Supreme Art" width={135} height={66} /><div>{company.name}</div></div>
          <div className="master-heading"><h2>PROCUREMENT MASTER REPORT</h2><div className="master-control"><span>{meta.code}</span><span>Date: {meta.date}</span><span>Issue Status: {meta.issue}</span></div></div>
        </div>
      </div>
      {/* Two rows: the line count, search, sort, supplier and the date range (applied as soon as a date is
          picked) with Print / Excel at the right end; under them the status pills. */}
      <div className="no-print" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
          <StatChip label="Lines" value={shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`} />
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          <SearchBox width={270} value={q} onChange={setQ} placeholder="🔍  Search item, supplier, PO / GRR…" />
          <SortBy options={SORT_OPTIONS} value={sort} onChange={setSort} minWidth={170} />
        </div>
        <PhoneFilters active={supplierFilter ? 1 : 0} label="Supplier & dates">
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          <select value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)}
            style={{ borderRadius: 8, border: "1px solid var(--border)", maxWidth: 220, width: "auto" }}>
            <option value="">All suppliers ({suppliers.length})</option>
            {suppliers.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          <label className="head-filter">From <input type="date" value={from} max={to} onChange={e => e.target.value && setRange({ from: e.target.value })} style={{ width: 138 }} /></label>
          <label className="head-filter">To <input type="date" value={to} min={from} onChange={e => e.target.value && setRange({ to: e.target.value })} style={{ width: 138 }} /></label>
        </div>
        </PhoneFilters>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginLeft: "auto", flexShrink: 0 }}>
          <button onClick={() => window.print()} className="btn btn-print">🖨 Print</button>
          <button onClick={exportXlsx} className="btn" disabled={shown.length === 0 || exporting}>{exporting ? "Exporting…" : "⬇ Excel"}</button>
        </div>
      </div>
      <div className="no-print m-chip-scroll" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
          {FILTERS.map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)} style={{
              padding: "3px 10px", fontSize: 12, fontWeight: 600, borderRadius: 999, cursor: "pointer",
              border: `1px solid ${filter === f.key ? "var(--brand)" : "var(--border)"}`,
              background: filter === f.key ? "var(--brand)" : "var(--bg)",
              color: filter === f.key ? "#fff" : "var(--text)",
            }}>{f.label} ({counts[f.key]})</button>
          ))}
      </div>

      {exportError && <p className="no-print" role="alert">{exportError}</p>}
      {cf.chips}
      {cf.modal}
      <div className="card master-table" style={{ WebkitOverflowScrolling: "touch" }}>
        <table className="m-cards">
          <thead>
            <tr>
              <th>Description {cf.head("description")}</th><th>Supplier {cf.head("supplier")}</th>
              <th>Demand # {cf.head("demandNo")}</th><th>PO # {cf.head("poNo")}</th><th>GRR # {cf.head("grr")}</th><th>Gate Pass No {cf.head("gatePass")}</th><th>Invoice No {cf.head("invNo")}</th><th>DC No {cf.head("dcNo")}</th><th>QC {cf.head("qc")}</th><th>Status {cf.head("status")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={10} style={{ textAlign: "center", padding: 24, color: "var(--text3)", fontSize: 13 }}>
                {cf.active || q.trim() || filter !== "all" || supplierFilter ? "No items match this filter." : "No demands, POs or GRRs in this range."}
              </td></tr>
            ) : shown.map((r, i) => {
              const st = STATUS_META[r.status];
              const gatePasses = r.grns.map(g => g.gatePass).filter(Boolean);

              const dcNos = r.grns.map(g => g.dcNo).filter(Boolean);
              return (
                <tr key={i}>
                  <td style={{ fontWeight: 600 }}>{r.description || "—"}</td>
                  <td className="m-full">{r.supplier || "—"}</td>
                  <td>
                    {r.demandNo
                      ? (r.demandId != null
                        ? <Link href={`/procurement/demand/${r.demandId}?ref=report`} className="doc-link">#{r.demandNo}</Link>
                        : `#${r.demandNo}`)
                      : "—"}
                    {r.demandDate && <div className="doc-date">{fmtDate(r.demandDate)}</div>}
                  </td>
                  <td>
                    {r.poId != null
                      ? <><Link href={`/procurement/po/${r.poId}?ref=report`} className="doc-link" style={{ fontWeight: 700, ...(r.status === "cancelled" ? { textDecoration: "line-through", color: "#B91C1C" } : {}) }} title={r.status === "cancelled" ? r.cancelNote : undefined}>#{r.poNo}</Link>
                          {r.poDate && <div className="doc-date">{fmtDate(r.poDate)}</div>}</>
                      : r.status === "nopo" ? (r.deletedPo
                        ? <span title={r.deletedPo.detail} style={{ color: "#9A3412", fontWeight: 700, fontSize: 12, cursor: "help" }}>{r.deletedPo.label}</span>
                        : <span style={{ color: "#6D28D9", fontWeight: 700, fontSize: 12, whiteSpace: "nowrap" }}>No PO</span>)
                      : r.status === "cancelled" ? <span style={{ color: "#475569", fontWeight: 700, fontSize: 12, whiteSpace: "nowrap" }}>Cancelled</span> : "—"}
                  </td>
                  <td>
                    {r.grns.length === 0 ? (r.poId != null ? <span style={{ color: "#B91C1C", fontWeight: 700, fontSize: 12, whiteSpace: "nowrap" }}>No GRR</span> : "—") : r.grns.map(g => (
                      <div key={g.id}>
                        <Link href={`/procurement/grn/${g.id}?ref=report`} className="doc-link">#{g.label}</Link>
                        <div className="doc-date">{fmtDate(g.date)}</div>
                      </div>
                    ))}
                  </td>
                  <td style={{ color: gatePasses.length ? "var(--text)" : "var(--text3)" }}>{gatePasses.length ? breakable(gatePasses.join(", ")) : "—"}</td>
                  <td>
                    {r.grns.length === 0 ? <span style={{ color: "var(--text3)" }}>—</span> : r.grns.map(g => (
                      <div key={g.id}>
                        {g.invoicePending
                          ? <span style={{ color: "#B45309", fontWeight: 700, fontSize: 12 }} title={`GRR #${g.label}: the supplier's invoice number isn't in yet`}>Pending</span>
                          : breakable(g.invNo)}
                      </div>
                    ))}
                  </td>
                  <td style={{ color: dcNos.length ? "var(--text)" : "var(--text3)" }}>{dcNos.length ? breakable(dcNos.join(", ")) : "—"}</td>
                  <td>
                    {/* One badge per GRR that received this line. */}
                    {r.grns.length === 0 ? <span style={{ color: "var(--text3)" }}>—</span>
                      : <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>{r.grns.map(g => <QcBadge key={g.id} result={g.qc} />)}</span>}
                  </td>
                  <td>
                    <span title={r.cancelNote} style={{ display: "inline-block", padding: "2px 10px", borderRadius: 999, background: st.bg, color: st.fg, fontSize: 11, fontWeight: 700, lineHeight: 1.35 }}>{st.label}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <style jsx>{`
        .master-letterhead { display: none; }
        /* The table fills the screen's width: each column has a fixed share, and long text (descriptions,
           supplier names, lists of DC / invoice numbers) wraps onto the next line instead of widening the
           table. Below 1100px it scrolls sideways rather than squeezing. */
        .master-table { padding: 0; overflow: auto; width: 100%; max-height: calc(100vh - 200px); min-height: 160px; }
        .master-table table { width: 100%; min-width: 1100px; table-layout: fixed; }
        .master-table th, .master-table td { padding: 7px 8px; vertical-align: top; }
        .master-table td { overflow-wrap: anywhere; line-height: 1.35; }
        .master-table thead th { background: #f3eee4; color: #111; position: sticky; top: 0; z-index: 3; white-space: normal; line-height: 1.2; vertical-align: bottom; }
        .master-table th:nth-child(1) { width: 22%; }
        .master-table th:nth-child(2) { width: 13%; }
        .master-table th:nth-child(3) { width: 7%; }
        .master-table th:nth-child(4) { width: 7%; }
        .master-table th:nth-child(5) { width: 7%; }
        .master-table th:nth-child(6) { width: 6%; }
        .master-table th:nth-child(7) { width: 11%; }
        .master-table th:nth-child(8) { width: 11%; }
        .master-table th:nth-child(9) { width: 7%; }
        .master-table th:nth-child(10) { width: 9%; }
        .master-table tbody tr:hover { transform: none; }
        @media print {
          .master-letterhead { display: block; font-family: "Times New Roman", serif; color: #000; break-inside: avoid; }
          .master-control { display: grid; grid-template-columns: 1fr 2fr 1fr; }
          .master-control span { padding: 2px; font-size: 10.5pt; line-height: 1.1; }
          .master-control span:last-child { border-right: 0; }
          .master-company { background: #f3eee4 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; display: flex; align-items: center; gap: 24px; border: 1px solid #000; padding: 5px 10px; font-size: 11pt; line-height: 1.5; }
          .master-company img { object-fit: contain; flex-shrink: 0; }
          .master-logo img { display: block; margin: 0 auto 4px; }
          .master-logo { width: 210px; flex-shrink: 0; text-align: center; color: #a32d2d; font-family: Arial, sans-serif; font-size: 9pt; font-weight: 700; }
          .master-heading { flex: 1; text-align: center; }
          .master-letterhead h2 { color: #a32d2d; text-align: center; font-size: 17pt; margin: 6px 0 7px; }
          .master-letterhead p { font-size: 9pt; margin-bottom: 12px; }
          .master-table { overflow: visible !important; max-height: none !important; width: 100% !important; max-width: none !important; border-radius: 0; border: none !important; box-shadow: none !important; }
          .master-table table { table-layout: fixed; width: 100% !important; min-width: 0 !important; }
          .master-table thead { display: table-header-group; }
          .master-table thead th { position: static; }
          .master-table tr { break-inside: avoid; }
          .master-table th, .master-table td { white-space: normal !important; }
          .master-table th { border: 1px solid #777; background: #f3eee4 !important; color: #111 !important; font-size: 10pt !important; line-height: 1.1; padding: 2px 4px; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          .master-table tbody tr, .master-table tbody tr:hover {
            position: static !important; z-index: auto !important;
            border: none !important; outline: none !important; box-shadow: none !important;
          }
          .master-table tbody td {
            border: none !important; outline: none !important; box-shadow: none !important;
          }
          .master-table th { letter-spacing: 0; }

          .master-table td span { white-space: normal !important; }
        }
        .doc-link { color: var(--brand); font-weight: 700; text-decoration: none; }
        .doc-link:hover { text-decoration: underline; }
        .doc-date { font-size: 10.5px; color: var(--text3); white-space: nowrap; }
      `}</style>
    </div>
  );
}
