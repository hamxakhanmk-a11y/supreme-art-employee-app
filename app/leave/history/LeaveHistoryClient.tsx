"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { usePageState } from "@/lib/usePageState";
import Link from "next/link";
import { downloadCSV } from "@/lib/csv";
import PrintHeader from "@/components/PrintHeader";
import PrintLandscape, { printLandscape } from "@/components/PrintLandscape";
import { PhoneFilters, SearchBox, SortBy, type SortOption } from "@/components/ListControls";
import { cmpText } from "@/lib/listTools";

type Emp = { id: number; employeeId: string; firstName: string; lastName: string };
type LT = { id: number; name: string; color: string | null };
type Req = {
  id: number; employeeId: number; leaveTypeId: number;
  startDate: string; endDate: string; days: number;
  reason: string | null; status: string;
  halfSegment: string | null;
  decidedBy: string | null; decisionNote: string | null;
};

type LeaveSort = "recent" | "startNew" | "startOld" | "name" | "nameDesc" | "id" | "days" | "type" | "status";
const LEAVE_SORT_OPTIONS: SortOption<LeaveSort>[] = [
  { value: "recent", label: "Latest requested" },
  { value: "startNew", label: "Start date (newest)" },
  { value: "startOld", label: "Start date (oldest)" },
  { value: "name", label: "Employee (A–Z)" },
  { value: "nameDesc", label: "Employee (Z–A)" },
  { value: "id", label: "Employee ID" },
  { value: "days", label: "Days (most first)" },
  { value: "type", label: "Leave type" },
  { value: "status", label: "Status" },
];

const STATUS = {
  pending:  { label: "Pending",  color: "var(--warning)", bg: "var(--warning-bg)" },
  approved: { label: "Approved", color: "var(--success)", bg: "var(--success-bg)" },
  rejected: { label: "Rejected", color: "var(--danger)",  bg: "var(--danger-bg)"  },
};

export default function LeaveHistoryClient({
  employees, leaveTypes, excludeHalfDay = false, onlyHalfDay = false,
}: { employees: Emp[]; leaveTypes: LT[]; excludeHalfDay?: boolean; onlyHalfDay?: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const yearAgo = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 10);

  const [from, setFrom] = usePageState("from", yearAgo);
  const [to, setTo] = usePageState("to", today);
  const [status, setStatus] = usePageState("status", "");
  const [query, setQuery] = usePageState("q", "");
  const [sort, setSort] = usePageState<LeaveSort>("sort", "recent");
  const [rows, setRows] = useState<Req[]>([]);
  const [loading, setLoading] = useState(false);

  // Only the newest request may fill the list (a restored date range starts a second one straight away).
  const fetchSeq = useRef(0);
  const fetchRows = useCallback(async () => {
    const mine = ++fetchSeq.current;
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (status) p.set("status", status);
      const res = await fetch(`/api/leave/requests?${p}`);
      const data = await res.json();
      if (mine === fetchSeq.current) setRows(Array.isArray(data) ? data : []);
    } finally { if (mine === fetchSeq.current) setLoading(false); }
  }, [from, to, status]);

  useEffect(() => { fetchRows(); }, [fetchRows]);

  const empById = new Map(employees.map(e => [e.id, e]));
  const typeById = new Map(leaveTypes.map(t => [t.id, t]));

  const matched = rows.filter(r => {
    if (excludeHalfDay && r.halfSegment) return false;
    if (onlyHalfDay && !r.halfSegment) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const e = empById.get(r.employeeId);
    const t = typeById.get(r.leaveTypeId);
    return [
      e?.firstName, e?.lastName, e?.employeeId, `${e?.firstName} ${e?.lastName}`,
      t?.name, r.status, r.reason,
    ].some(f => f && String(f).toLowerCase().includes(q));
  });

  // "recent" is the order the server sends (newest request first); the rest re-order it.
  const filtered = (() => {
    const nameOf = (r: Req) => { const e = empById.get(r.employeeId); return e ? `${e.firstName} ${e.lastName}` : ""; };
    const cmp: Record<LeaveSort, (a: Req, b: Req) => number> = {
      recent: () => 0,
      startNew: (a, b) => b.startDate.localeCompare(a.startDate),
      startOld: (a, b) => a.startDate.localeCompare(b.startDate),
      name: (a, b) => cmpText(nameOf(a), nameOf(b)) || b.startDate.localeCompare(a.startDate),
      nameDesc: (a, b) => cmpText(nameOf(b), nameOf(a)) || b.startDate.localeCompare(a.startDate),
      id: (a, b) => cmpText(empById.get(a.employeeId)?.employeeId, empById.get(b.employeeId)?.employeeId) || b.startDate.localeCompare(a.startDate),
      days: (a, b) => b.days - a.days || b.startDate.localeCompare(a.startDate),
      type: (a, b) => cmpText(typeById.get(a.leaveTypeId)?.name, typeById.get(b.leaveTypeId)?.name) || b.startDate.localeCompare(a.startDate),
      status: (a, b) => cmpText(a.status, b.status) || b.startDate.localeCompare(a.startDate),
    };
    return [...matched].sort(cmp[sort]);
  })();

  const totals = {
    total: filtered.length,
    days: filtered.reduce((sum, r) => sum + r.days, 0),
    approved: filtered.filter(r => r.status === "approved").length,
    pending: filtered.filter(r => r.status === "pending").length,
    rejected: filtered.filter(r => r.status === "rejected").length,
  };

  const exportCSV = () => {
    downloadCSV(`leave-history-${from}_to_${to}`,
      ["From", "To", "Days", "Employee ID", "Employee", "Type", "Status", "Reason", "Decided By", "Decision Note"],
      filtered.map(r => {
        const e = empById.get(r.employeeId);
        const t = typeById.get(r.leaveTypeId);
        return [
          r.startDate, r.endDate, r.days,
          e?.employeeId || "", e ? `${e.firstName} ${e.lastName}` : "",
          t?.name || "", STATUS[r.status as keyof typeof STATUS]?.label || r.status,
          r.reason || "", r.decidedBy || "", r.decisionNote || "",
        ];
      })
    );
  };

  // Said on the printout, so a search that narrowed the list is not mistaken for the whole history.
  const empMeta = query.trim() ? `Search: ${query.trim()}` : undefined;

  return (
    <>
      <PrintLandscape />
      <PrintHeader
        title="Leave History"
        subtitle={`${new Date(from).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} — ${new Date(to).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`}
        meta={empMeta}
      />
      {/* One row: the counts first, then the controls (each group wraps as a whole); Print and Excel stay together at the right. */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <div className="m-chip-scroll" style={{ display: "flex", gap: 6, flexShrink: 0 }}>
          <Stat label="Total" value={totals.total} color="#1a1a1a" bg="#fafaf6" />
          <Stat label="Days" value={totals.days} color="var(--primary)" bg="var(--primary-soft)" />
          <Stat label="Approved" value={totals.approved} color="var(--success)" bg="var(--success-bg)" />
          <Stat label="Pending" value={totals.pending} color="var(--warning)" bg="var(--warning-bg)" />
          <Stat label="Rejected" value={totals.rejected} color="var(--danger)" bg="var(--danger-bg)" />
        </div>
        <div className="no-print" style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <SearchBox value={query} onChange={setQuery} placeholder="🔍  Search employee, type, status, reason…" width={210} />
          <SortBy options={LEAVE_SORT_OPTIONS} value={sort} onChange={setSort} minWidth={165} />
        </div>
        <PhoneFilters active={(from !== yearAgo ? 1 : 0) + (to !== today ? 1 : 0) + (status ? 1 : 0)} label="Dates & status">
        <div className="no-print" style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
          <span style={LBL}>From</span>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ width: 138 }} />
          <span style={LBL}>To</span>
          <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ width: 138 }} />
        </div>
        <div className="no-print" style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <select value={status} onChange={e => setStatus(e.target.value)} style={{ width: 110 }} title="Status">
            <option value="">All status</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        </PhoneFilters>
        <div className="no-print" style={{ display: "flex", gap: 8, marginLeft: "auto", flexShrink: 0 }}>
          <button onClick={printLandscape} className="btn btn-print">🖨 Print</button>
          <button onClick={exportCSV} className="btn btn-primary" disabled={!filtered.length}>⬇ Excel</button>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: "auto", WebkitOverflowScrolling: "touch" }}>
        {loading ? <div className="empty">Loading…</div>
          : filtered.length === 0 ? <div className="empty">No leave records match.</div>
          : (
          <table className="m-cards">
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th className="num-strong">Days</th>
                <th>Employee</th>
                <th>Type</th>
                <th>Status</th>
                <th>Reason</th>
                <th className="no-print" style={{ textAlign: "right" }}>Form</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => {
                const e = empById.get(r.employeeId);
                const t = typeById.get(r.leaveTypeId);
                const s = STATUS[r.status as keyof typeof STATUS];
                return (
                  <tr key={r.id}>
                    <td>{new Date(r.startDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</td>
                    <td>{new Date(r.endDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</td>
                    <td className="num-strong">{r.days}</td>
                    <td className="m-title">
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{e ? `${e.firstName} ${e.lastName}` : `#${r.employeeId}`}</div>
                      <div style={{ fontSize: 11, color: "#888" }}>{e?.employeeId}</div>
                    </td>
                    <td>
                      {t && <span className="badge" style={{ background: `${t.color || "#888"}22`, color: t.color || "#555" }}>{t.name}</span>}
                    </td>
                    <td>{s && <span className="badge" style={{ background: s.bg, color: s.color }}>{s.label}</span>}</td>
                    <td className="m-full" style={{ color: "#666", maxWidth: 250 }}>{r.reason || "—"}</td>
                    <td className="no-print" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Link href={`/leave/${r.id}`} className="btn btn-sm">View / Print</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

const LBL: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: "var(--text2)", letterSpacing: 0.4, textTransform: "uppercase" };

function Stat({ label, value, color, bg }: { label: string; value: number; color: string; bg: string }) {
  return (
    <div style={{ display: "inline-flex", alignItems: "baseline", gap: 6, padding: "3px 9px", borderRadius: 8, background: bg, border: `1px solid ${color}33` }}>
      <span style={{ fontSize: 15, fontWeight: 700, color }}>{value}</span>
      <span style={{ fontSize: 10.5, color, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</span>
    </div>
  );
}
