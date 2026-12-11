"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import { usePageState } from "@/lib/usePageState";
import Link from "next/link";
import { useCanEdit, ViewOnlyNotice } from "@/components/MeProvider";
import { downloadCSV } from "@/lib/csv";
import PrintHeader from "@/components/PrintHeader";
import { DEFAULT_CHECK_IN, lateMinutes, formatLate, SHIFT_END } from "@/lib/attendance";
import { karachiHHMM, NIGHT_SHIFT_FROM } from "@/lib/deviceAttendance";
import type { DeviceDayRow } from "@/app/api/attendance/device-day/route";
import { SearchBox, SortBy, type SortOption } from "@/components/ListControls";
import { matchesQuery, cmpText } from "@/lib/listTools";

type Row = {
  id: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  status: "present" | "absent" | "leave" | "half-day" | "holiday" | null;
  checkIn: string | null;
  checkOut: string | null;
  notes: string | null;
};

const STATUS = {
  present:    { label: "Present",   color: "#15803D", bg: "#e3f5e3" },
  absent:     { label: "Absent",    color: "#DC2626", bg: "#fde2e2" },
  leave:      { label: "Leave",     color: "#D97706", bg: "#fdebd0" },
  "half-day": { label: "Half-day",  color: "#1D4ED8", bg: "#dfe8fc" },
} as const;

const DEFAULT_CHECK_OUT = "16:45";

type DaySort = "name" | "nameDesc" | "id" | "department" | "designation" | "status" | "checkin";
const DAY_SORT_OPTIONS: SortOption<DaySort>[] = [
  { value: "name", label: "Name (A–Z)" },
  { value: "nameDesc", label: "Name (Z–A)" },
  { value: "id", label: "Employee ID" },
  { value: "department", label: "Department" },
  { value: "designation", label: "Designation" },
  { value: "status", label: "Status (unmarked first)" },
  { value: "checkin", label: "Check-in time" },
];
const STATUS_RANK: Record<string, number> = { unmarked: 0, absent: 1, leave: 2, "half-day": 3, present: 4 };
const nameOf = (r: Row) => `${r.firstName} ${r.lastName}`;
const DAY_SORTS: Record<DaySort, (a: Row, b: Row) => number> = {
  name: (a, b) => cmpText(nameOf(a), nameOf(b)),
  nameDesc: (a, b) => cmpText(nameOf(b), nameOf(a)),
  id: (a, b) => cmpText(a.employeeId, b.employeeId),
  department: (a, b) => cmpText(a.department, b.department) || cmpText(nameOf(a), nameOf(b)),
  designation: (a, b) => cmpText(a.designation, b.designation) || cmpText(nameOf(a), nameOf(b)),
  status: (a, b) => (STATUS_RANK[a.status ?? "unmarked"] - STATUS_RANK[b.status ?? "unmarked"]) || cmpText(nameOf(a), nameOf(b)),
  checkin: (a, b) => cmpText(a.checkIn, b.checkIn) || cmpText(nameOf(a), nameOf(b)),
};

// Statuses shown as inline pills in each row (Half-day is its own button).
const ROW_PILLS = ["present", "absent", "leave"] as const;

// "Fill from device" only touches these statuses; absent, leave and holiday
// with punches are shown to HR to sort out by hand.
const DEVICE_FILLABLE: Row["status"][] = [null, "present", "half-day"];

// The register times the fingerprint device gives for one day: check-in is the
// first IN; check-out is the last OUT, but no later than the shift end, since
// overtime is recorded separately on the Overtime page (from time inside only).
// A missing OUT falls back to the shift end.
function deviceTimes(d: DeviceDayRow | undefined, date: string) {
  const t = d?.timeline;
  if (!t?.firstIn || d?.nightShift) return null;
  const shiftEnd = Date.parse(`${date}T${SHIFT_END}:00+05:00`);
  const checkOut = t.lastOut && Date.parse(t.lastOut) < shiftEnd ? karachiHHMM(t.lastOut) : DEFAULT_CHECK_OUT;
  return { checkIn: karachiHHMM(t.firstIn), checkOut };
}

// Last OUT as shown to HR, marked when it's after midnight.
function deviceOutLabel(d: DeviceDayRow | undefined, date: string) {
  const out = d?.timeline.lastOut;
  if (!out) return d?.timeline.current === "in" ? "still in" : "no OUT";
  const nextDay = Date.parse(out) >= Date.parse(`${date}T00:00:00+05:00`) + 86_400_000;
  return `${karachiHHMM(out)}${nextDay ? " +1 day" : ""}`;
}

export default function AttendancePage() {
  const canEdit = useCanEdit("attendance");
  const canClose = useCanEdit("attendance.close");
  const canOffDay = useCanEdit("attendance.offday");
  const today = new Date().toISOString().slice(0, 10);
  // The day being marked always starts at today (not remembered), so nobody marks a past day by accident.
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<Row[]>([]);
  const [closed, setClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = usePageState("q", "");
  const [sort, setSort] = usePageState<DaySort>("sort", "name");
  // Bumped each time the day is loaded: the sort order is worked out then (and when the sort is changed),
  // not on every click, so a row does not jump away from under the cursor when it is marked.
  const [loadVersion, setLoadVersion] = useState(0);

  // "Mark OFF Day" inline panel
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const [showOffPicker, setShowOffPicker] = useState(false);
  const [offFrom, setOffFrom] = useState(tomorrow);
  const [offTo, setOffTo] = useState("");
  const [offBusy, setOffBusy] = useState(false);

  const applyOffDays = async () => {
    if (!offFrom) return;
    const dates: string[] = [];
    const start = new Date(offFrom);
    const end = offTo ? new Date(offTo) : start;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      dates.push(d.toISOString().slice(0, 10));
    }
    setOffBusy(true); setError(null);
    try {
      const res = await fetch("/api/attendance/bulk-off", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dates, status: "holiday" }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Failed"); }
      setShowOffPicker(false);
      // Refresh in case one of the marked dates is the current view
      fetchData(date);
    } catch (e: any) { setError(e.message); }
    finally { setOffBusy(false); }
  };

  const fetchData = useCallback(async (d: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/attendance?date=${d}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setRows(data.rows);
      setClosed(data.closed);
      setLoadVersion(v => v + 1);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(date); }, [date, fetchData]);

  // Fingerprint device punches for the day, by employee. Optional: if it
  // fails, the page works exactly as before.
  const [device, setDevice] = useState<{ date: string; byEmp: Map<number, DeviceDayRow> } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/attendance/device-day?date=${date}`, { cache: "no-store" })
      .then(res => (res.ok ? res.json() : null))
      .then((j: { rows: DeviceDayRow[] } | null) => {
        if (cancelled || !j) return;
        const byEmp = new Map<number, DeviceDayRow>();
        for (const r of j.rows) if (r.employeeId !== null) byEmp.set(r.employeeId, r);
        setDevice({ date, byEmp });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [date]);
  const deviceFor = (id: number) => (device?.date === date ? device.byEmp.get(id) : undefined);

  const updateRow = (id: number, patch: Partial<Row>) =>
    setRows(prev => prev.map(r => r.id === id ? { ...r, ...patch } : r));

  const persist = async (emp: Row, patch: Partial<Row>) => {
    if (closed) return;
    const merged = { ...emp, ...patch };
    // Don't auto-mark anyone. Only save once the admin has explicitly
    // picked a status pill — typing a check-in time or note before
    // choosing a status does nothing.
    if (!merged.status) return;
    setSavingId(emp.id);
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: emp.id, date,
          status: merged.status,
          checkIn: merged.checkIn || null,
          checkOut: merged.checkOut || null,
          notes: merged.notes || null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Save failed");
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSavingId(null);
    }
  };

  const mark = (emp: Row, status: Row["status"]) => {
    const patch: Partial<Row> = { status };
    if (status === "present" && !emp.checkIn)  patch.checkIn  = DEFAULT_CHECK_IN;
    if (status === "present" && !emp.checkOut) patch.checkOut = DEFAULT_CHECK_OUT;
    updateRow(emp.id, patch);
    persist(emp, patch);
  };

  const [markingAll, setMarkingAll] = useState(false);
  const markAllPresent = async () => {
    if (closed) return;
    setMarkingAll(true);
    const unmarked = rows.filter(r => !r.status);
    for (const emp of unmarked) {
      const patch = { status: "present" as const, checkIn: emp.checkIn || DEFAULT_CHECK_IN, checkOut: emp.checkOut || DEFAULT_CHECK_OUT };
      updateRow(emp.id, patch);
      await persist(emp, patch);
    }
    setMarkingAll(false);
  };

  // Rows the device can fill, and rows with punches that HR marked absent or
  // on leave (left alone, shown as a warning).
  const deviceFills = rows.flatMap(r => {
    const t = deviceTimes(deviceFor(r.id), date);
    if (!t || !DEVICE_FILLABLE.includes(r.status)) return [];
    const status = r.status ?? "present";
    if (r.status === status && r.checkIn === t.checkIn && r.checkOut === t.checkOut) return [];
    return [{ emp: r, patch: { status, ...t } as Partial<Row> }];
  });
  const deviceConflicts = rows.filter(r => deviceFor(r.id)?.timeline.firstIn && !deviceFor(r.id)!.nightShift && !DEVICE_FILLABLE.includes(r.status));
  const deviceNightShifts = rows.filter(r => deviceFor(r.id)?.nightShift);

  const [fillingFromDevice, setFillingFromDevice] = useState(false);
  const fillFromDevice = async () => {
    if (closed || !deviceFills.length) return;
    if (!confirm(
      `Set check-in and check-out from the fingerprint device for ${deviceFills.length} employee(s)?\n\n` +
      `Unmarked employees with punches are marked Present. Check-in is their first punch, so lateness after ${DEFAULT_CHECK_IN} counts. ` +
      `Check-out is their last punch, or ${DEFAULT_CHECK_OUT} if they stayed later: record overtime on the Overtime page.`,
    )) return;
    setFillingFromDevice(true);
    setError(null);
    for (const { emp, patch } of deviceFills) {
      updateRow(emp.id, patch);
      await persist(emp, patch);
    }
    setFillingFromDevice(false);
  };

  // Half-day works even on closed days — employees often file the form
  // after HR has already locked the day. The server allows status='half-day'
  // through the day-closed gate.
  const markHalfDay = async (emp: Row) => {
    setSavingId(emp.id);
    setError(null);
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: emp.id, date,
          status: "half-day",
          checkIn: emp.checkIn || null,
          checkOut: emp.checkOut || null,
          notes: emp.notes || "Half-day (filed after day close)",
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Save failed");
      }
      updateRow(emp.id, { status: "half-day" });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSavingId(null);
    }
  };

  const unmark = async (emp: Row) => {
    if (closed || !emp.status) return;
    if (!confirm(`Unmark ${emp.firstName} ${emp.lastName} for ${date}? This clears their status, check-in/out, and notes for this day.`)) return;
    setSavingId(emp.id);
    setError(null);
    try {
      const res = await fetch(`/api/attendance?employeeId=${emp.id}&date=${date}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Unmark failed");
      }
      updateRow(emp.id, { status: null, checkIn: null, checkOut: null, notes: null });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSavingId(null);
    }
  };

  const [unmarkingAll, setUnmarkingAll] = useState(false);
  const unmarkAll = async () => {
    if (closed) return;
    const markedCount = rows.length - summary.unmarked;
    if (!markedCount) return;
    if (!confirm(`Unmark all ${markedCount} marked employee(s) for ${date}? This clears every status, check-in/out, and note for this day.`)) return;
    setUnmarkingAll(true);
    setError(null);
    try {
      const res = await fetch(`/api/attendance?date=${date}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Unmark all failed");
      }
      setRows(prev => prev.map(r => ({ ...r, status: null, checkIn: null, checkOut: null, notes: null })));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUnmarkingAll(false);
    }
  };

  const closeDay = async () => {
    if (!confirm(`Close attendance for ${date}? After closing, no changes can be made unless you reopen the day.`)) return;
    const res = await fetch("/api/attendance/close", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date }),
    });
    if (res.ok) setClosed(true);
    else { const j = await res.json().catch(() => ({})); setError(j.error || "Failed to close"); }
  };

  const reopenDay = async () => {
    if (!confirm(`Reopen attendance for ${date}? Edits will be allowed again.`)) return;
    const res = await fetch(`/api/attendance/close?date=${date}`, { method: "DELETE" });
    if (res.ok) setClosed(false);
  };

  const exportCSV = () => {
    downloadCSV(`attendance-${date}`,
      ["Employee ID", "Name", "Designation", "Department", "Status", "Check-in", "Check-out", "Notes"],
      view.map(r => [
        r.employeeId, `${r.firstName} ${r.lastName}`, r.designation || "", r.department || "",
        r.status ? ((STATUS as any)[r.status]?.label ?? r.status) : "Unmarked",
        r.checkIn || "", r.checkOut || "", r.notes || "",
      ])
    );
  };

  const summary = {
    present: rows.filter(r => r.status === "present").length,
    absent:  rows.filter(r => r.status === "absent").length,
    leave:   rows.filter(r => r.status === "leave").length,
    halfday: rows.filter(r => r.status === "half-day").length,
    unmarked:rows.filter(r => r.status === null).length,
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const orderedIds = useMemo(() => [...rows].sort(DAY_SORTS[sort]).map(r => r.id), [sort, loadVersion]);
  const view = useMemo(() => {
    const byId = new Map(rows.map(r => [r.id, r]));
    return orderedIds.map(id => byId.get(id)).filter((r): r is Row => !!r).filter(r => matchesQuery(query, [
      r.firstName, r.lastName, nameOf(r), r.employeeId, r.designation, r.department, r.notes,
      r.status ? STATUS[r.status as keyof typeof STATUS]?.label ?? r.status : "unmarked",
    ]));
  }, [rows, orderedIds, query]);

  if (!canEdit) return <ViewOnlyNotice title="Attendance marking is edit-only" />;

  return (
    <div className="fade-up">
      <PrintHeader title="Daily Attendance" subtitle={new Date(date).toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })} meta={closed ? "Status: CLOSED" : "Status: Open for marking"} />
      {/* Header */}
      <div className="no-print" style={{ display: "flex", justifyContent: "flex-start", alignItems: "center", marginBottom: 10, gap: 14, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} style={{ width: "auto" }} />
          {!closed && summary.unmarked > 0 && (
            <button onClick={markAllPresent} disabled={markingAll}
              style={{
                padding: "8px 16px", borderRadius: 8,
                border: "1px solid #15803D",
                background: "#15803D", color: "#fff",
                fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
                boxShadow: "0 2px 6px rgba(21,128,61,0.30)",
                cursor: markingAll ? "wait" : "pointer",
                opacity: markingAll ? 0.7 : 1,
              }}>
              {markingAll ? "Marking…" : `✓ Mark All Present (${summary.unmarked})`}
            </button>
          )}
          {!closed && deviceFills.length > 0 && (
            <button onClick={fillFromDevice} disabled={fillingFromDevice}
              title="Check-in and check-out from the fingerprint device's first and last punch"
              style={{
                padding: "8px 16px", borderRadius: 8,
                border: "1px solid var(--brand)",
                background: "#fff", color: "var(--brand)",
                fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
                cursor: fillingFromDevice ? "wait" : "pointer",
                opacity: fillingFromDevice ? 0.7 : 1,
              }}>
              {fillingFromDevice ? "Filling…" : `☝ Fill from device (${deviceFills.length})`}
            </button>
          )}
          {!closed && rows.length - summary.unmarked > 0 && (
            <button onClick={unmarkAll} disabled={unmarkingAll}
              style={{
                padding: "8px 16px", borderRadius: 8,
                border: "1px solid #DC2626",
                background: "#fff", color: "#DC2626",
                fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
                cursor: unmarkingAll ? "wait" : "pointer",
                opacity: unmarkingAll ? 0.7 : 1,
              }}>
              {unmarkingAll ? "Unmarking…" : `✕ Unmark All (${rows.length - summary.unmarked})`}
            </button>
          )}
          {canOffDay && <button onClick={() => setShowOffPicker(v => !v)}
            style={{
              padding: "8px 16px", borderRadius: 8,
              border: "1px solid #475569",
              background: "#475569", color: "#fff",
              fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
              boxShadow: "0 2px 6px rgba(71,85,105,0.30)",
              cursor: "pointer",
            }}>
            🌙 Mark OFF Day
          </button>}
          <button onClick={() => window.print()} className="btn btn-print">🖨 Print</button>
          <button onClick={exportCSV} className="btn" disabled={!rows.length}>⬇ Excel (CSV)</button>
          {!canClose ? (closed && <span className="badge" style={{ background: "#DC2626", alignSelf: "center" }}>🔒 Day closed</span>) : !closed ? (
            <button onClick={closeDay} disabled={!rows.length}
              style={{
                padding: "8px 16px", borderRadius: 8,
                border: "1px solid #B45309",
                background: "#F59E0B", color: "#1f1300",
                fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
                boxShadow: "0 2px 6px rgba(245,158,11,0.35)",
                cursor: rows.length ? "pointer" : "not-allowed",
                opacity: rows.length ? 1 : 0.6,
              }}>
              🔒 Close Day
            </button>
          ) : (
            <button onClick={reopenDay}
              style={{
                padding: "8px 16px", borderRadius: 8,
                border: "1px solid #991B1B",
                background: "#DC2626", color: "#fff",
                fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
                boxShadow: "0 2px 6px rgba(220,38,38,0.35)",
                cursor: "pointer",
              }}>
              🔓 Day Closed — Reopen
            </button>
          )}
        </div>
      </div>

      {/* Mark OFF Day inline panel */}
      {showOffPicker && (
        <div className="no-print card" style={{ marginBottom: 14, borderColor: "#475569", borderWidth: 2, background: "#f8fafc" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>🌙 Mark OFF for all employees</div>
              <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>
                Stamps every active employee as Holiday for the selected date(s).
              </div>
            </div>
            <button onClick={() => setShowOffPicker(false)} className="btn btn-sm">Cancel</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 10, alignItems: "end" }}>
            <div>
              <label className="form-label">From *</label>
              <input type="date" value={offFrom} onChange={e => setOffFrom(e.target.value)} />
            </div>
            <div>
              <label className="form-label">To (optional)</label>
              <input type="date" value={offTo} onChange={e => setOffTo(e.target.value)} />
            </div>
            <button onClick={applyOffDays} disabled={offBusy || !offFrom}
              style={{
                padding: "9px 20px", borderRadius: 8,
                border: "1px solid #475569", background: "#475569", color: "#fff",
                fontSize: 13, fontWeight: 700, letterSpacing: 0.3,
                cursor: offBusy ? "wait" : "pointer",
                opacity: offBusy ? 0.7 : 1,
              }}>
              {offBusy ? "Marking…" : "Apply"}
            </button>
          </div>
        </div>
      )}

      {deviceConflicts.length > 0 && (
        <div className="card no-print" style={{ borderColor: "#B45309", color: "#7C2D12", marginBottom: 16, fontSize: 13 }}>
          <strong>Punched on the device but marked {[...new Set(deviceConflicts.map(r => r.status))].join(" / ")}:</strong>{" "}
          {deviceConflicts.map(r => `${r.firstName} ${r.lastName}`).join(", ")}. Check these by hand; Fill from device leaves them as they are.
        </div>
      )}

      {deviceNightShifts.length > 0 && (
        <div className="card no-print" style={{ borderColor: "#B45309", color: "#7C2D12", marginBottom: 16, fontSize: 13 }}>
          <strong>Night shift (first punch after {NIGHT_SHIFT_FROM}):</strong>{" "}
          {deviceNightShifts.map(r => `${r.firstName} ${r.lastName}`).join(", ")}. Fill from device skips them, since day-shift lateness and overtime
          don&apos;t apply. Enter their times by hand.
        </div>
      )}

      {error && (
        <div className="card" style={{ borderColor: "var(--danger)", color: "var(--danger)", marginBottom: 16 }}>
          <strong>Error:</strong> {error}
        </div>
      )}

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <div className="no-print" style={{ display: "flex", gap: 10, flexShrink: 0 }}>
          <SearchBox width={340} value={query} onChange={setQuery} placeholder="🔍  Search by name, ID, designation, department, status, notes…" />
          <SortBy options={DAY_SORT_OPTIONS} value={sort} onChange={setSort} minWidth={190} />
        </div>
        <div style={{ display: "flex", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
          <StatChip label="Present"  count={summary.present}  color="#15803D" bg="#e3f5e3" />
          <StatChip label="Absent"   count={summary.absent}   color="#DC2626" bg="#fde2e2" />
          <StatChip label="Leave"    count={summary.leave}    color="#D97706" bg="#fdebd0" />
          <StatChip label="Half-day" count={summary.halfday}  color="#1D4ED8" bg="#dfe8fc" />
          <StatChip label="Unmarked" count={summary.unmarked} color="#888"    bg="#f3f3f3" />
        </div>
      </div>
      {query && !loading && <div className="no-print" style={{ fontSize: 12, color: "var(--text2)", marginBottom: 8 }}>Showing {view.length} of {rows.length}</div>}

      {/* Table */}
      <div className="card" style={{ padding: 0, overflow: "auto", WebkitOverflowScrolling: "touch" }}>
        {loading ? (
          <div className="empty">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="empty">No employees found. Add employees first.</div>
        ) : view.length === 0 ? (
          <div className="empty">No employee matches “{query}”.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th style={{ width: 50 }}></th>
                <th>Employee</th>
                <th>Status</th>
                <th style={{ width: 110 }}>Check-in</th>
                <th style={{ width: 110 }}>Check-out</th>
                <th>Notes</th>
                <th style={{ width: 50, textAlign: "center" }} className="no-print">·</th>
              </tr>
            </thead>
            <tbody>
              {view.map(r => (
                <tr key={r.id}>
                  <td>
                    {r.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.photoUrl} alt="" className="avatar" style={{ width: 52, height: 52 }} />
                    ) : (
                      <div className="avatar" style={{ width: 52, height: 52, background: "linear-gradient(135deg, var(--brand), var(--brand-dark))", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700 }}>
                        {r.firstName[0]}{r.lastName[0]}
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{r.firstName} {r.lastName}</div>
                    <div style={{ fontSize: 11, color: "#888" }}>{r.employeeId} · {r.designation || "—"}</div>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {ROW_PILLS.map(s => {
                        const active = r.status === s;
                        return (
                          <button
                            key={s}
                            disabled={closed || savingId === r.id}
                            onClick={() => mark(r, s)}
                            style={{
                              padding: "5px 11px", borderRadius: 6, fontSize: 11.5,
                              fontWeight: 700, letterSpacing: 0.3,
                              background: active ? STATUS[s].color : "#fff",
                              color: active ? "#fff" : STATUS[s].color,
                              border: `1.5px solid ${STATUS[s].color}`,
                              boxShadow: active ? `0 2px 6px ${STATUS[s].color}55` : "none",
                              cursor: closed ? "not-allowed" : "pointer",
                              opacity: closed ? 0.6 : 1,
                              transition: "all 0.15s",
                            }}
                          >
                            {STATUS[s].label}
                          </button>
                        );
                      })}
                      {/* Half-day stands alone: always enabled, works even on closed days. */}
                      {(() => {
                        const s = "half-day" as const;
                        const active = r.status === s;
                        return (
                          <button
                            key={s}
                            disabled={savingId === r.id}
                            onClick={() => markHalfDay(r)}
                            title={closed
                              ? "Half-day filed late — allowed even though day is closed"
                              : "Mark Half-day"}
                            style={{
                              marginLeft: 4,
                              padding: "5px 11px", borderRadius: 6, fontSize: 11.5,
                              fontWeight: 700, letterSpacing: 0.3,
                              background: active ? STATUS[s].color : "#fff",
                              color: active ? "#fff" : STATUS[s].color,
                              border: `1.5px dashed ${STATUS[s].color}`,
                              boxShadow: active ? `0 2px 6px ${STATUS[s].color}55` : "none",
                              cursor: "pointer",
                              transition: "all 0.15s",
                            }}
                          >
                            ½ Half-day
                          </button>
                        );
                      })()}
                    </div>
                  </td>
                  <td>
                    <input type="time" value={r.checkIn ?? ""} disabled={closed}
                      onChange={e => updateRow(r.id, { checkIn: e.target.value })}
                      onBlur={() => persist(r, {})}
                      style={{ padding: "5px 8px", fontSize: 12, borderColor: r.checkIn && r.checkIn > DEFAULT_CHECK_IN ? "#DC2626" : undefined }} />
                    {lateMinutes(r.checkIn) > 0 && (
                      <div style={{ fontSize: 10, color: "#DC2626", fontWeight: 700, marginTop: 2 }}>Late {formatLate(lateMinutes(r.checkIn))}</div>
                    )}
                    {deviceFor(r.id)?.timeline.firstIn && (
                      <div className="no-print" style={{ fontSize: 10.5, color: "#888", marginTop: 2 }} title="First punch on the fingerprint device">
                        Device {karachiHHMM(deviceFor(r.id)!.timeline.firstIn!)}
                      </div>
                    )}
                  </td>
                  <td>
                    <input type="time" value={r.checkOut ?? ""} disabled={closed}
                      onChange={e => updateRow(r.id, { checkOut: e.target.value })}
                      onBlur={() => persist(r, {})}
                      style={{ padding: "5px 8px", fontSize: 12 }} />
                    {deviceFor(r.id)?.timeline.firstIn && (
                      <div className="no-print" style={{ fontSize: 10.5, color: "#888", marginTop: 2 }} title="Last punch on the fingerprint device">
                        Device {deviceOutLabel(deviceFor(r.id), date)}
                      </div>
                    )}
                  </td>
                  <td>
                    <input type="text" value={r.notes ?? ""} disabled={closed}
                      placeholder="Add note…"
                      onChange={e => updateRow(r.id, { notes: e.target.value })}
                      onBlur={() => persist(r, {})}
                      style={{ padding: "5px 8px", fontSize: 12 }} />
                  </td>
                  <td className="no-print" style={{ textAlign: "center" }}>
                    <Link href={`/employees/${r.id}/attendance`}
                      style={{ color: "var(--brand)", textDecoration: "none", fontSize: 12, fontWeight: 600 }}>
                      History
                    </Link>
                    {r.status && !closed && (
                      <button onClick={() => unmark(r)} disabled={savingId === r.id}
                        title="Clear this day's status, check-in/out, and notes"
                        style={{
                          display: "block", marginTop: 4, marginInline: "auto",
                          background: "none", border: "none", padding: 0,
                          color: "#DC2626", fontSize: 11, fontWeight: 600, letterSpacing: 0.2,
                          cursor: savingId === r.id ? "wait" : "pointer",
                          opacity: savingId === r.id ? 0.6 : 1,
                        }}>
                        ✕ Unmark
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatChip({ label, count, color, bg }: { label: string; count: number; color: string; bg: string }) {
  return (
    <div className="card" style={{ background: bg, borderColor: `${color}33`, padding: "5px 12px", display: "flex", alignItems: "baseline", justifyContent: "center", gap: 8 }}>
      <span style={{ fontSize: 18, fontWeight: 700, color, lineHeight: 1 }}>{count}</span>
      <span style={{ fontSize: 10.5, color, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</span>
    </div>
  );
}
