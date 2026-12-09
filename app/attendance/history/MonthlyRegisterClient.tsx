"use client";
import { useMemo } from "react";
import { usePageState } from "@/lib/usePageState";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import SidebarSlot from "@/components/SidebarSlot";
import { downloadRegisterXlsx } from "@/lib/xlsx";
import PrintHeader from "@/components/PrintHeader";
import PrintLandscape, { printLandscape } from "@/components/PrintLandscape";
import { SearchBox, SortBy } from "@/components/ListControls";
import { empMatches } from "@/lib/listTools";
import { lateMinutes, formatLate, sortEmployees, SORT_OPTIONS, type SortKey, workedMinutesForDay, overtimeMinutes, countsTowardYield, formatHoursHM, workStatus, workPercent, formatPercent, type WorkStatus, DAILY_EXPECTED_MINUTES } from "@/lib/attendance";

type Emp = {
  id: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  department: string | null;
  designation: string | null;
  status: string;
  createdAt?: string | Date | null;
};
type Rec = { employeeId: number; date: string; status: string; checkIn: string | null; checkOut?: string | null; officialLeaveMin?: number; personalLeaveMin?: number };

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// Status code (short) + colors. Half-day shows as "P" (still Present)
// with a tiny ½ corner marker — half-day employees are credited as present.
const CODE = {
  present:    { code: "P",  marker: "",  color: "#15803D", bg: "#dcf5dc" },
  absent:     { code: "A",  marker: "",  color: "#DC2626", bg: "#fcdada" },
  leave:      { code: "L",  marker: "",  color: "#D97706", bg: "#fdebd0" },
  "half-day": { code: "P",  marker: "½", color: "#15803D", bg: "#dcf5dc" },
  holiday:    { code: "H",  marker: "",  color: "#0E7490", bg: "#cffafe" },
  // Days off marked through /api/attendance/bulk-off with status "week-off" (counted as week-offs on salary slips).
  "week-off": { code: "W",  marker: "",  color: "#475569", bg: "#e2e8f0" },
} as const;
// A status this register has no code for still shows (as its first letter) instead of breaking the whole page.
const codeFor = (c: string) => CODE[c as Code] ?? { code: c.slice(0, 1).toUpperCase(), marker: "", color: "#475569", bg: "#f1f5f9" };

type Code = keyof typeof CODE;

export default function MonthlyRegisterClient({
  year, month, daysInMonth, employees, records,
  rangeFrom, rangeTo,
}: {
  year: number; month: number; daysInMonth: number; employees: Emp[]; records: Rec[];
  // If set, the toolbar shows from/to pickers instead of just month/year.
  rangeFrom?: string; rangeTo?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();

  // record lookup by `${employeeId}-${day}`
  const byKey = useMemo(() => {
    const m = new Map<string, { status: string; checkIn: string | null; checkOut: string | null; officialLeaveMin: number; personalLeaveMin: number }>();
    for (const r of records) {
      const day = parseInt(r.date.slice(8, 10));
      m.set(`${r.employeeId}-${day}`, {
        status: r.status, checkIn: r.checkIn, checkOut: r.checkOut ?? null,
        officialLeaveMin: r.officialLeaveMin ?? 0, personalLeaveMin: r.personalLeaveMin ?? 0,
      });
    }
    return m;
  }, [records]);

  const [sort, setSort] = usePageState<SortKey>("sort", "id");
  const [query, setQuery] = usePageState("q", "");

  // Show active employees, plus anyone who has attendance this month even if
  // they've since exited — so a mid-month leaver's record still appears.
  const empIdsWithRecords = useMemo(() => new Set(records.map(r => r.employeeId)), [records]);
  const activeEmps = useMemo(
    () => sortEmployees(employees.filter(e => (e.status === "active" || empIdsWithRecords.has(e.id)) && empMatches(query, e)), sort),
    [employees, sort, empIdsWithRecords, query]
  );

  // Live "time required": only counts calendar days that have actually been
  // marked so far this month (not the full month), same live scoping as the yield %.
  const markedDaysInMonth = useMemo(() => {
    const activeIds = new Set(activeEmps.map(e => e.id));
    const days = new Set<number>();
    for (const r of records) {
      if (!activeIds.has(r.employeeId) || !countsTowardYield(r.status)) continue;
      days.add(parseInt(r.date.slice(8, 10)));
    }
    return days.size;
  }, [records, activeEmps]);
  const requiredMinutes = markedDaysInMonth * DAILY_EXPECTED_MINUTES;

  const cellFor = (emp: Emp, day: number) => {
    const stored = byKey.get(`${emp.id}-${day}`);
    return (stored?.status as Code | undefined) ?? null;
  };
  const lateFor = (emp: Emp, day: number) => lateMinutes(byKey.get(`${emp.id}-${day}`)?.checkIn);
  const leavesFor = (emp: Emp, day: number) => {
    const stored = byKey.get(`${emp.id}-${day}`);
    return { official: stored?.officialLeaveMin ?? 0, personal: stored?.personalLeaveMin ?? 0 };
  };

  // Per-employee tallies. Half-day counts as a full P (the employee was
  // present) but is also tracked in `Half` so HR can see how many half-days.
  const tally = (emp: Emp) => {
    let P = 0, A = 0, L = 0, H = 0, Half = 0, Late = 0, LateMin = 0, WorkedMin = 0, MarkedDays = 0, OffLvMin = 0, PerLvMin = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const c = cellFor(emp, day);
      const late = lateFor(emp, day);
      const lv = leavesFor(emp, day);
      const ot = overtimeMinutes(byKey.get(`${emp.id}-${day}`)?.checkOut);
      if (late > 0) { Late++; LateMin += late; }
      OffLvMin += lv.official; PerLvMin += lv.personal;
      WorkedMin += workedMinutesForDay(c, late, lv.personal, ot);
      if (!c) continue;
      if (countsTowardYield(c)) MarkedDays++;
      if (c === "present") P++;
      else if (c === "half-day") { P++; Half++; }
      else if (c === "absent") A++;
      else if (c === "leave") L++;
      else if (c === "holiday") H++;
    }
    const percent = workPercent(WorkedMin, MarkedDays);
    return {
      P, A, L, H, Half, Late, LateMin, WorkedMin, MarkedDays, OffLvMin, PerLvMin,
      status: workStatus(percent), percent,
    };
  };

  const changeMonth = (delta: number) => {
    let y = year, m = month + delta;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    router.push(`${pathname}?year=${y}&month=${m}`);
  };
  const setMonth = (m: number) => router.push(`${pathname}?year=${year}&month=${m}`);
  const setYear = (y: number) => router.push(`${pathname}?year=${y}&month=${month}`);

  // Day-of-week label for header (S M T W T F S)
  const dowLabel = (day: number) => {
    const d = new Date(year, month - 1, day);
    return ["S", "M", "T", "W", "T", "F", "S"][d.getDay()];
  };
  const isSunday = (day: number) => new Date(year, month - 1, day).getDay() === 0;

  const buildExport = () => {
    const dayCols = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
    const headers = ["Emp ID", "Full Name", "Department", "Designation", ...dayCols, "P", "Half", "A", "L", "H", "Late Days", "Late Time (incl. personal lv)", "Official Lv", "Personal Lv", "Worked Hrs", "Status %"];
    const rows = activeEmps.map(e => {
      const t = tally(e);
      const cells = Array.from({ length: daysInMonth }, (_, i) => {
        const c = cellFor(e, i + 1);
        const late = lateFor(e, i + 1);
        const lv = leavesFor(e, i + 1);
        if (!c) return "";
        const v = codeFor(c);
        let code = v.marker ? `${v.code}${v.marker}` : v.code;
        if (late > 0) code += ` (Late ${formatLate(late)})`;
        if (lv.official > 0) code += ` (OL ${formatHoursHM(lv.official)})`;
        if (lv.personal > 0) code += ` (PL ${formatHoursHM(lv.personal)})`;
        return code;
      });
      return [
        e.employeeId, `${e.firstName} ${e.lastName}`, e.department || "", e.designation || "",
        ...cells, t.P, t.Half, t.A, t.L, t.H, t.Late, formatLate(t.LateMin + t.PerLvMin),
        t.OffLvMin ? formatHoursHM(t.OffLvMin) : "", t.PerLvMin ? formatHoursHM(t.PerLvMin) : "",
        formatHoursHM(t.WorkedMin), formatPercent(t.percent),
      ];
    });
    return { headers, rows };
  };

  const exportXlsx = async () => {
    const { headers, rows } = buildExport();
    await downloadRegisterXlsx({
      filename: `monthly-register-${MONTHS[month - 1]}-${year}`,
      sheetName: `${MONTHS[month - 1].slice(0, 3)} ${year}`,
      title: `Monthly Attendance Register — ${MONTHS[month - 1]} ${year}`,
      headers, rows,
      dayRange: [4, 4 + daysInMonth - 1],
    });
  };

  const today = new Date();
  const years = Array.from({ length: 5 }, (_, i) => today.getFullYear() - 2 + i);

  return (
    <>
      <PrintLandscape />
      <PrintHeader
        title="Monthly Attendance Register"
        subtitle={`${MONTHS[month - 1]} ${year}`}
      />

      {/* Toolbar */}
      {rangeFrom && rangeTo ? (
        <RangeToolbar
          pathname={pathname}
          from={rangeFrom}
          to={rangeTo}
          onPrint={printLandscape}
          onExport={exportXlsx}
          years={years}
          sort={sort}
          onSortChange={setSort}
          query={query}
          onQueryChange={setQuery}
        />
      ) : (
        <div className="no-print" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <Link href="/attendance" className="btn btn-primary btn-sm">＋ Mark Today</Link>
          <button onClick={() => changeMonth(-1)} className="btn btn-sm">‹ Prev</button>
          <select value={month} onChange={e => setMonth(parseInt(e.target.value))} style={{ width: 140 }}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select value={year} onChange={e => setYear(parseInt(e.target.value))} style={{ width: 100 }}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={() => changeMonth(1)} className="btn btn-sm">Next ›</button>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <SearchBox value={query} onChange={setQuery} placeholder="🔍  Search employee…" />
            <SortSelect value={sort} onChange={setSort} />
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <button onClick={printLandscape} className="btn btn-print">🖨 Print</button>
            <button onClick={exportXlsx} className="btn btn-primary">⬇ Excel</button>
          </div>
        </div>
      )}

      {/* Codes legend: on paper here, on screen in the sidebar under the sub-tabs */}
      <SideLegendBox>
        <LegendChip code="P"  label="Present"  c="#15803D" />
        <LegendChip code="A"  label="Absent"   c="#DC2626" />
        <LegendChip code="L"  label="Leave"    c="#D97706" />
        <LegendChip code="H"  label="Holiday"  c="#0E7490" />
        <LegendChip code="P" marker="½" label="Half-day (present)" c="#15803D" />
        <LegendChip code="P" marker="15m" label="Late arrival (shows minutes/hours late)" c="#15803D" />
        <LegendChip code="OL" label="Official hourly leave (excused, not deducted)" c="#0E7490" />
        <LegendChip code="PL" label="Personal hourly leave (deducted like lateness, included in Late Time)" c="#9333EA" />
        <YieldNote />
      </SideLegendBox>
      <div className="print-only"><div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", marginBottom: 12, fontSize: 12, color: "var(--text2)" }}>
        <strong style={{ color: "var(--text)" }}>Codes:</strong>
        <LegendChip code="P"  label="Present"  c="#15803D" />
        <LegendChip code="A"  label="Absent"   c="#DC2626" />
        <LegendChip code="L"  label="Leave"    c="#D97706" />
        <LegendChip code="H"  label="Holiday"  c="#0E7490" />
        <LegendChip code="P" marker="½" label="Half-day (present)" c="#15803D" />
        <LegendChip code="P" marker="15m" label="Late arrival (shows minutes/hours late)" c="#15803D" />
        <LegendChip code="OL" label="Official hourly leave (excused, not deducted)" c="#0E7490" />
        <LegendChip code="PL" label="Personal hourly leave (deducted like lateness, included in Late Time)" c="#9333EA" />
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <StatusBadge status="ok" percent={97} /> / <StatusBadge status="not-ok" percent={80} />
          <span>= live yield: total worked hours ÷ total required hours for days marked so far × 100 (8:10–16:45, 1h break, minus lateness &amp; personal leave, plus overtime after 16:45 — can exceed 100%)</span>
        </span>
      </div></div>

      {/* Live time-required summary */}
      <RequiredHoursPanel
        label={`${MONTHS[month - 1]} ${year}`}
        markedDays={markedDaysInMonth}
        totalDays={daysInMonth}
        requiredMinutes={requiredMinutes}
      />

      {/* Register table */}
      <div className="card register-wrap" style={{ padding: 0, overflow: "auto" }}>
        <table className="register-table">
          <thead>
            {/* Top banner row — print only / accent */}
            <tr className="register-banner">
              <th colSpan={4 + daysInMonth + 11} style={{ textAlign: "center", fontSize: 13, fontWeight: 800, letterSpacing: 1, color: "#fff", background: "linear-gradient(180deg, var(--brand) 0%, var(--brand-dark) 100%)", padding: "10px 8px", textTransform: "uppercase" }}>
                📋 Monthly Attendance Register — {MONTHS[month - 1]} {year}
              </th>
            </tr>
            <tr className="register-head">
              <th className="fz fz1">Emp ID</th>
              <th className="fz fz2">Full Name</th>
              <th className="col-dept">Department</th>
              <th className="col-desig">Designation</th>
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => (
                <th key={day} className={`day-h ${isSunday(day) ? "day-sun" : ""}`}>
                  <div style={{ fontSize: 11, fontWeight: 700 }}>{day}</div>
                  <div style={{ fontSize: 8, fontWeight: 500, opacity: 0.6, marginTop: 1 }}>{dowLabel(day)}</div>
                </th>
              ))}
              <th className="tot-h" style={{ color: "#15803D" }}>P</th>
              <th className="tot-h" style={{ color: "#1D4ED8" }}>½</th>
              <th className="tot-h" style={{ color: "#DC2626" }}>A</th>
              <th className="tot-h" style={{ color: "#D97706" }}>L</th>
              <th className="tot-h" style={{ color: "#0E7490" }}>H</th>
              <th className="tot-h" style={{ color: "#DC2626" }}>Lt</th>
              <th className="tot-h" style={{ color: "#DC2626" }} title="Lateness + personal hourly leave">Late Time</th>
              <th className="tot-h" style={{ color: "#0E7490" }} title="Official hourly leave — excused, not deducted">OL</th>
              <th className="tot-h" style={{ color: "#9333EA" }} title="Personal hourly leave — deducted like lateness">PL</th>
              <th className="tot-h">Worked Hrs</th>
              <th className="tot-h">Status</th>
            </tr>
          </thead>
          <tbody>
            {activeEmps.length === 0 && (
              <tr><td colSpan={4 + daysInMonth + 11} className="empty">No active employees.</td></tr>
            )}
            {activeEmps.map(emp => {
              const t = tally(emp);
              return (
                <tr key={emp.id}>
                  <td className="emp-id fz fz1">{emp.employeeId}</td>
                  <td className="emp-name fz fz2">
                    {emp.firstName} {emp.lastName}
                    {emp.status !== "active" && <span className="exited-tag">exited</span>}
                  </td>
                  <td className="emp-dept">{emp.department || "—"}</td>
                  <td className="emp-desig">{emp.designation || "—"}</td>
                  {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => {
                    const c = cellFor(emp, day);
                    const late = lateFor(emp, day);
                    const lv = leavesFor(emp, day);
                    if (!c) return <td key={day} className={`day-c ${isSunday(day) ? "day-sun-c" : ""}`} />;
                    const v = codeFor(c);
                    let title = c.replace("-", " ");
                    if (late > 0) title += ` — late ${formatLate(late)}`;
                    if (lv.official > 0) title += ` — official leave ${formatHoursHM(lv.official)}`;
                    if (lv.personal > 0) title += ` — personal leave ${formatHoursHM(lv.personal)}`;
                    return (
                      <td key={day} className="day-c" style={{ background: v.bg, color: v.color, fontWeight: 700, position: "relative" }} title={title}>
                        {v.code}
                        {v.marker && <span className="day-marker">{v.marker}</span>}
                        {late > 0 && <span className="day-marker-late">{formatLate(late, true)}</span>}
                      </td>
                    );
                  })}
                  <td className="tot-c" style={{ color: "#15803D" }}>{t.P}</td>
                  <td className="tot-c" style={{ color: "#1D4ED8" }}>{t.Half || ""}</td>
                  <td className="tot-c" style={{ color: "#DC2626" }}>{t.A}</td>
                  <td className="tot-c" style={{ color: "#D97706" }}>{t.L}</td>
                  <td className="tot-c" style={{ color: "#0E7490" }}>{t.H || ""}</td>
                  <td className="tot-c" style={{ color: "#DC2626" }}>{t.Late || ""}</td>
                  <td className="tot-c" style={{ color: "#DC2626", fontSize: 11 }}>{formatLate(t.LateMin + t.PerLvMin)}</td>
                  <td className="tot-c" style={{ color: "#0E7490", fontSize: 11 }}>{t.OffLvMin ? formatHoursHM(t.OffLvMin) : ""}</td>
                  <td className="tot-c" style={{ color: "#9333EA", fontSize: 11 }}>{t.PerLvMin ? formatHoursHM(t.PerLvMin) : ""}</td>
                  <td className="tot-c" style={{ fontSize: 11 }}>{formatHoursHM(t.WorkedMin)}</td>
                  <td className="tot-c"><StatusBadge status={t.status} percent={t.percent} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <style jsx global>{`
        /* Cap the height so the table scrolls inside its own box — that lets the
           column-header row stay frozen at the top while the rows scroll. */
        .register-wrap { max-width: 100%; max-height: 78vh; }
        .register-table {
          border-collapse: collapse;
          font-size: 11px;
          font-family: var(--font);
          background: var(--bg);
          width: max-content;
          min-width: 100%;
        }
        .register-table th, .register-table td {
          border: 1px solid var(--border);
          padding: 5px 6px;
          text-align: center;
          background: var(--bg);
          white-space: nowrap;
        }
        .register-table thead th {
          background: var(--bg2);
          color: var(--text);
          font-weight: 700;
          font-size: 11px;
          padding: 6px 6px;
          text-transform: none;
          letter-spacing: 0;
        }
        .register-table .day-h { min-width: 26px; padding: 4px 2px; }
        .register-table .day-h.day-sun { background: #e2e8f0; color: var(--brand-dark); }
        .register-table .tot-h { background: #f3eee4; min-width: 38px; }
        .register-table .day-c { width: 26px; min-width: 26px; padding: 4px 2px; font-size: 10.5px; }
        .register-table .day-c.day-sun-c { background: #f1f5f9; }
        /* Half-day / Late corner marker on a Present cell */
        .register-table .day-marker {
          position: absolute;
          top: 1px; right: 2px;
          font-size: 7.5px;
          font-weight: 800;
          color: #1D4ED8;
          line-height: 1;
        }
        .register-table .day-marker-late {
          position: absolute;
          bottom: 0px; left: 1px;
          font-size: 6.5px;
          font-weight: 800;
          color: #DC2626;
          line-height: 1;
          white-space: nowrap;
        }
        .register-table .tot-c { font-weight: 700; font-size: 12px; background: #fdf8ee; }
        .register-table .emp-id  { font-weight: 700; color: var(--brand); text-align: left; padding-left: 10px; }
        .register-table .emp-name { font-weight: 600; text-align: left; padding-left: 10px; }
        .register-table .exited-tag { margin-left: 6px; font-size: 8.5px; font-weight: 700; color: #9A3412; background: #ffedd5; border-radius: 999px; padding: 1px 5px; vertical-align: middle; }
        .register-table .emp-desig { text-align: left; padding-left: 10px; color: var(--text2); }
        .register-table .emp-dept { text-align: left; padding-left: 10px; color: var(--text2); width: 82px; white-space: normal; line-height: 1.15; }
        /* Frozen Emp ID + Name columns — stay pinned while day columns scroll (Excel-style). */
        .register-table .fz { position: sticky; z-index: 3; }
        .register-table thead th.fz { z-index: 4; }
        .register-table .fz1 { left: 0; width: 120px; min-width: 120px; max-width: 120px; }
        .register-table .fz2 { left: 120px; box-shadow: 2px 0 0 var(--border); }
        /* Freeze the column-header row at the top of the scroll box; the red
           banner above it scrolls away. Frozen corner cells (Emp ID / Name) get
           the highest z so they win in both directions. */
        .register-table thead tr.register-head th { position: sticky; top: 0; z-index: 4; }
        .register-table thead tr.register-head th.fz { z-index: 6; }
        .register-table tbody tr:hover td.day-c[style] { /* keep colored cells */ }

        @media print {
          @page { size: A4 landscape; margin: 6mm; }
          .register-banner { display: table-row !important; }
          .register-wrap { overflow: visible !important; max-height: none !important; border: none !important; box-shadow: none !important; }
          /* The table can't get wider than the page, so we make it a little
             bigger downward instead: slightly larger text and taller rows.
             Names stay on one line (there's spare width); Department +
             Designation are dropped on paper. */
          .register-table { font-size: 9.5px; width: 100%; }
          .register-table th, .register-table td { padding: 4px 2px; }
          .register-table thead th { font-size: 9.5px; }
          .register-table .tot-c, .register-table .tot-h { font-size: 9.5px; }
          .register-table .day-h { min-width: 0; padding: 4px 1px; }
          .register-table .day-c { width: auto; min-width: 0; padding: 4px 1px; font-size: 9.5px; }
          .register-table .tot-h { min-width: 0; }
          .register-table .col-dept, .register-table .emp-dept,
          .register-table .col-desig, .register-table .emp-desig { display: none; }
          .register-table .emp-id { padding-left: 4px; font-size: 9px; }
          .register-table .emp-name { padding-left: 4px; }
          .register-table .status-pill { padding: 1px 3px !important; font-size: 9px !important; }
          /* Un-freeze for print so columns lay out normally on paper. */
          .register-table .fz { position: static; box-shadow: none; }
          .register-table thead tr.register-head th { position: static; }
          .register-table .fz1, .register-table .fz2 { width: auto; min-width: 0; max-width: none; }
          /* Keep each employee on one line and repeat the header on every page. */
          .register-table tbody tr { break-inside: avoid; }
          .register-table thead { display: table-header-group; }
        }
      `}</style>
    </>
  );
}

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function RangeToolbar({
  pathname, from, to, onPrint, onExport, years, sort, onSortChange, query, onQueryChange,
}: {
  pathname: string;
  from: string; to: string;
  onPrint: () => void;
  onExport: () => void;
  years: number[];
  sort?: SortKey;
  onSortChange?: (s: SortKey) => void;
  query?: string;
  onQueryChange?: (q: string) => void;
}) {
  const router = useRouter();
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);

  const apply = (newFrom: string, newTo: string) => {
    router.push(`${pathname}?from=${newFrom}&to=${newTo}`);
  };
  const setFromYear = (y: number) => apply(`${y}-${String(fm).padStart(2, "0")}`, to);
  const setFromMonth = (m: number) => apply(`${fy}-${String(m).padStart(2, "0")}`, to);
  const setToYear = (y: number) => apply(from, `${y}-${String(tm).padStart(2, "0")}`);
  const setToMonth = (m: number) => apply(from, `${ty}-${String(m).padStart(2, "0")}`);

  const presetSingleMonth = (y: number, m: number) => {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    apply(ym, ym);
  };
  const presetYear = (y: number) => apply(`${y}-01`, `${y}-12`);
  const presetYTD = () => {
    const now = new Date();
    apply(`${now.getFullYear()}-01`, `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <div className="no-print" style={{ marginBottom: 12 }}>
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
      <Link href="/attendance" className="btn btn-primary">＋ Mark Today</Link>
      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", letterSpacing: 0.4, marginLeft: 6 }}>FROM</span>
      <select value={fm} onChange={e => setFromMonth(parseInt(e.target.value))} style={{ width: 112 }}>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
      <select value={fy} onChange={e => setFromYear(parseInt(e.target.value))} style={{ width: 78 }}>
        {years.map(y => <option key={y} value={y}>{y}</option>)}
      </select>
      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", letterSpacing: 0.4 }}>TO</span>
      <select value={tm} onChange={e => setToMonth(parseInt(e.target.value))} style={{ width: 112 }}>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
      <select value={ty} onChange={e => setToYear(parseInt(e.target.value))} style={{ width: 78 }}>
        {years.map(y => <option key={y} value={y}>{y}</option>)}
      </select>
      <div style={{ display: "flex", gap: 4, marginLeft: 2 }}>
        <button onClick={() => presetSingleMonth(fy, fm)} className="btn btn-sm" title="Current month only">This month</button>
        <button onClick={presetYTD} className="btn btn-sm" title="January through current month">YTD</button>
        <button onClick={() => presetYear(fy)} className="btn btn-sm" title="Full calendar year">Full year</button>
      </div>
      <div style={{ flex: 1 }} />
      <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
        <button onClick={onPrint} className="btn btn-print">🖨 Print</button>
        <button onClick={onExport} className="btn btn-primary">⬇ Excel</button>
      </div>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {onQueryChange && <SearchBox value={query ?? ""} onChange={onQueryChange} placeholder="🔍  Search employee…" width={230} />}
      {sort && onSortChange && <SortSelect value={sort} onChange={onSortChange} />}
    </div>
    </div>
  );
}

// The code legend in the sidebar, one code to a line. On a phone the sidebar is a strip of tabs with no room for
// it, so there it is a fold-out "Codes" box in the page instead.
export function SideLegendBox({ children }: { children: React.ReactNode }) {
  return (
    <>
    <details className="m-only no-print reg-legend-phone">
      <summary>What the codes mean</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12, color: "var(--text2)", paddingTop: 8 }}>{children}</div>
    </details>
    <SidebarSlot>
      <div style={{ borderTop: "1px dashed var(--border)", margin: "14px 14px 0", paddingTop: 12, display: "flex", flexDirection: "column", gap: 8, fontSize: 11, color: "var(--text2)" }}>
        <strong style={{ color: "var(--text)", fontSize: 11.5, letterSpacing: 0.6 }}>CODES</strong>
        {children}
      </div>
    </SidebarSlot>
    </>
  );
}

export function YieldNote() {
  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <span><StatusBadge status="ok" percent={97} /> / <StatusBadge status="not-ok" percent={80} /></span>
      <span style={{ fontSize: 10.5, lineHeight: 1.4 }}>= live yield: total worked hours ÷ total required hours for days marked so far × 100 (8:10–16:45, 1h break, minus lateness &amp; personal leave, plus overtime after 16:45 — can exceed 100%)</span>
    </span>
  );
}

export function SortSelect({ value, onChange }: { value: SortKey; onChange: (s: SortKey) => void }) {
  return <SortBy options={SORT_OPTIONS} value={value} onChange={onChange} minWidth={150} />;
}

// Live "time required" summary — required hours only count days marked so far
// (not the whole period), matching the live yield %. Accepts either one period
// (Monthly view) or several (Range view, "each month" broken out).
export function RequiredHoursPanel({
  label, markedDays, totalDays, requiredMinutes, months,
}: {
  label?: string; markedDays?: number; totalDays?: number; requiredMinutes?: number;
  months?: { label: string; markedDays: number; requiredMinutes: number }[];
}) {
  const items = months ?? [{ label: label!, markedDays: markedDays!, requiredMinutes: requiredMinutes! }];
  const totalRequired = items.reduce((sum, i) => sum + i.requiredMinutes, 0);
  const totalDaysRequired = items.reduce((sum, i) => sum + i.markedDays, 0);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "5px 10px", marginBottom: 6, borderLeft: "3px solid var(--brand)", background: "var(--bg2)", borderRadius: 4, fontSize: 11 }}>
      <span style={{ fontSize: 13, lineHeight: 1 }}>⏱</span>
      <span style={{ fontWeight: 700, color: "var(--text2)", textTransform: "uppercase", letterSpacing: 0.3, fontSize: 10 }}>
        Required{months ? "" : ` — ${label}`}
      </span>
      <span style={{ fontWeight: 800, color: "var(--brand)" }}>{formatHoursHM(totalRequired)} hrs</span>
      <span style={{ color: "var(--text3)" }}>·</span>
      <span style={{ fontWeight: 800, color: "var(--brand)" }}>{totalDaysRequired} day{totalDaysRequired === 1 ? "" : "s"}</span>
      {!months ? (
        <span style={{ color: "var(--text3)" }}>({markedDays}/{totalDays} days marked × 7h35m, live)</span>
      ) : (
        <span style={{ display: "flex", gap: 8, flexWrap: "wrap", color: "var(--text3)" }}>
          {items.map(i => (
            <span key={i.label}>{i.label}: <strong style={{ color: "var(--brand-dark)" }}>{formatHoursHM(i.requiredMinutes)}</strong> ({i.markedDays}d)</span>
          ))}
        </span>
      )}
    </div>
  );
}

export function StatusBadge({ status, percent }: { status: WorkStatus; percent: number }) {
  const ok = status === "ok";
  return (
    <span className="status-pill" style={{
      display: "inline-block", padding: "3px 9px", fontSize: 10, fontWeight: 800,
      borderRadius: 999, letterSpacing: 0.3,
      color: ok ? "#15803D" : "#DC2626", background: ok ? "#dcf5dc" : "#fcdada",
    }}>
      {formatPercent(percent)}
    </span>
  );
}

function LegendChip({ code, marker, label, c }: { code: string; marker?: string; label: string; c: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span style={{
        position: "relative",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        minWidth: 22, height: 18, padding: "0 4px",
        borderRadius: 4, background: `${c}22`, color: c,
        fontSize: 10, fontWeight: 800, letterSpacing: 0.2,
      }}>
        {code}
        {marker && (
          <span style={{
            position: "absolute", top: -2, right: -3,
            fontSize: 8, fontWeight: 800, color: marker === "½" ? "#1D4ED8" : "#DC2626",
            lineHeight: 1,
          }}>{marker}</span>
        )}
      </span>
      <span style={{ fontSize: 11 }}>= {label}</span>
    </span>
  );
}
