import { db } from "@/lib/db";
import { activityLog } from "@/lib/schema";
import { and, desc, ilike, or } from "drizzle-orm";
import ActivityFeed from "@/components/ActivityFeed";
import ActivityFilters from "@/components/ActivityFilters";

export const dynamic = "force-dynamic";

type SP = { q?: string; type?: string };

// Each type is the start of the actions it covers ("po" → po.create, po.delete…).
const TYPES: { value: string; label: string; prefixes: string[] }[] = [
  { value: "", label: "All activity", prefixes: [] },
  { value: "attendance", label: "Attendance", prefixes: ["attendance"] },
  { value: "leave", label: "Leave", prefixes: ["leave"] },
  { value: "overtime", label: "Overtime", prefixes: ["overtime"] },
  { value: "salary", label: "Salary", prefixes: ["salary"] },
  { value: "employee", label: "Employee", prefixes: ["employee"] },
  { value: "kpi", label: "KPI", prefixes: ["kpi"] },
  { value: "purchase", label: "Purchase", prefixes: ["purchase"] },
  { value: "demand", label: "Demand", prefixes: ["demand"] },
  { value: "po", label: "Purchase order", prefixes: ["po"] },
  { value: "grr", label: "GRR", prefixes: ["grn", "grr"] },
  { value: "station", label: "Station", prefixes: ["station"] },
  { value: "capa", label: "CAPA", prefixes: ["capa"] },
  { value: "users", label: "Users & roles", prefixes: ["user", "roles"] },
];

export default async function ActivityLogPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = (sp.q || "").trim();
  const type = (sp.type || "").trim();

  const conds = [];
  const prefixes = TYPES.find(t => t.value === type)?.prefixes ?? (type ? [type] : []);
  if (prefixes.length) conds.push(or(...prefixes.map(p => ilike(activityLog.action, `${p}.%`))));
  if (q) conds.push(or(ilike(activityLog.summary, `%${q}%`), ilike(activityLog.userName, `%${q}%`)));

  const rows = await db.select().from(activityLog)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(activityLog.createdAt))
    .limit(300);

  return (
    <div className="fade-up">
      {/* One row: the entry count, then the search and type, which filter as you type / pick. The log is always
          newest first (and capped at the last 300), so there is no sort control. */}
      <div className="no-print" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ display: "flex", flexShrink: 0 }}>
          <div style={{ display: "inline-flex", alignItems: "baseline", gap: 6, padding: "3px 10px", borderRadius: 8, background: "#fafaf6", border: "1px solid var(--border)" }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>{rows.length}</span>
            <span style={{ fontSize: 10.5, color: "var(--text2)", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>Entries</span>
          </div>
        </div>
        <ActivityFilters q={q} type={type} types={TYPES.map(t => ({ value: t.value, label: t.label }))} />
      </div>

      <div className="card">
        <ActivityFeed rows={rows} linkEmployees />
      </div>
    </div>
  );
}
