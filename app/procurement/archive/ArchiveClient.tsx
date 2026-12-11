"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { SearchBox } from "@/components/ListControls";
import { StatChip } from "@/components/ReportExportControls";
import { usePageState } from "@/lib/usePageState";

type Kind = "demand" | "po" | "grn";
export type ArchiveItem = {
  id: number; kind: Kind; label: string; date: string; dateText: string; details: string; lines: string[];
  deletedOn: string; deletedDay: string; deletedAt: string; deletedBy: string;
  erased: boolean;   // deleted before the Archive existed: only its Activity Log line is left, so no Restore
};

const KIND_COLOR: Record<Kind, string> = { demand: "#1D4ED8", po: "#B45309", grn: "#047857" };

export default function ArchiveClient({ items, kinds, canRestore, canPurge, kindLabel }: {
  items: ArchiveItem[]; kinds: Kind[]; canRestore: Record<Kind, boolean>; canPurge: boolean; kindLabel: Record<Kind, string>;
}) {
  const router = useRouter();
  const [tab, setTab] = usePageState<"all" | Kind>("tab", "all");
  const [q, setQ] = usePageState("q", "");
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const match = (text: string) => { const s = q.trim().toLowerCase(); return !s || text.toLowerCase().includes(s); };
  const shown = useMemo(() => items.filter(a => (tab === "all" || a.kind === tab)
    && match([a.label, a.details, a.deletedBy, a.dateText, a.deletedOn, ...a.lines].join(" "))), [items, tab, q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function restore(a: ArchiveItem) {
    if (!confirm(`Put ${a.label} back on the ${kindLabel[a.kind]} list?`)) return;
    setBusy(a.id);
    const res = await fetch(`/api/procurement/archive/${a.id}`, { method: "POST" });
    setBusy(null);
    if (res.ok) router.refresh(); else alert((await res.json().catch(() => ({}))).error || "Restore failed");
  }
  async function purge(a: ArchiveItem) {
    if (!confirm(`Delete ${a.label} for good?\n\nIt is removed from the Archive and can't be brought back.`)) return;
    setBusy(a.id);
    const res = await fetch(`/api/procurement/archive/${a.id}`, { method: "DELETE" });
    setBusy(null);
    if (res.ok) router.refresh(); else alert((await res.json().catch(() => ({}))).error || "Delete failed");
  }

  const count = (k: "all" | Kind) => items.filter(a => k === "all" || a.kind === k).length;
  const Badge = ({ k }: { k: Kind }) => (
    <span style={{ display: "inline-block", padding: "1px 8px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, color: KIND_COLOR[k], background: `${KIND_COLOR[k]}14`, border: `1px solid ${KIND_COLOR[k]}40` }}>{kindLabel[k]}</span>
  );

  return (
    <div className="fade-up">
      <div className="no-print" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <StatChip label="In the Archive" value={shown.length === items.length ? items.length : `${shown.length} of ${items.length}`} />
        <SearchBox width={300} value={q} onChange={setQ} placeholder="🔍  Search number, supplier, item, who…" />
      </div>
      {kinds.length > 1 && (
        <div className="tabs no-print" role="tablist" aria-label="Document type" style={{ marginBottom: 10 }}>
          {(["all", ...kinds] as ("all" | Kind)[]).map(k => (
            <button key={k} role="tab" aria-selected={tab === k} className={`tab${tab === k ? " active" : ""}`} onClick={() => setTab(k)}>
              {k === "all" ? "All" : kindLabel[k]} <span style={{ opacity: 0.7, marginLeft: 4 }}>{count(k)}</span>
            </button>
          ))}
        </div>
      )}
      <p className="muted" style={{ fontSize: 13, margin: "0 0 10px" }}>
        A deleted demand, PO or GRR comes here whole. <b>Restore</b> puts it back on its list as it was{canPurge ? "; only you (Super Admin) can delete it for good" : "; only the Super Admin can delete it for good"}.
        {items.some(a => a.erased) && <> Rows marked <i>Erased</i> were deleted before the Archive existed: the document itself is gone, so they can&apos;t be restored — what&apos;s shown is what the Activity Log kept.</>}
      </p>

      <div className="card fit-card">
        <table className="m-cards mt-4">
          <thead>
            <tr>
              <th>Type</th><th>Number</th><th>Date</th><th>Details</th><th>Deleted on</th><th>Deleted by</th>
              <th className="no-print" style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={7} className="muted" style={{ textAlign: "center", padding: 22 }}>Nothing in the Archive{q || tab !== "all" ? " matches" : " yet"}.</td></tr>}
            {shown.map(a => (
              <FragmentRow key={a.id} a={a} open={open === a.id} onToggle={() => setOpen(open === a.id ? null : a.id)} badge={<Badge k={a.kind} />}
                actions={a.erased ? <span className="muted" style={{ fontSize: 12 }} title="Deleted before the Archive existed — the document was erased, only the Activity Log line is left">Erased · can&apos;t restore</span> : <>
                  <button className="btn btn-xs" style={{ marginRight: 4 }} onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? "Hide" : "View"}</button>
                  {canRestore[a.kind] && <button className="btn btn-xs btn-restricted" style={{ marginRight: 4 }} disabled={busy === a.id} onClick={() => restore(a)}>Restore</button>}
                  {canPurge && <button className="btn btn-xs btn-restricted" disabled={busy === a.id} onClick={() => purge(a)}>Delete for good</button>}
                </>} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FragmentRow({ a, open, onToggle, badge, actions }: { a: ArchiveItem; open: boolean; onToggle: () => void; badge: React.ReactNode; actions: React.ReactNode }) {
  return (
    <>
      <tr onClick={a.erased ? undefined : onToggle} style={{ cursor: a.erased ? "default" : "pointer", ...(a.erased ? { color: "var(--text3)" } : {}) }} title={a.erased ? undefined : "Click to see its lines"}>
        <td>{badge}</td>
        <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{a.label}</td>
        <td style={{ whiteSpace: "nowrap" }}>{a.dateText || "—"}</td>
        <td style={{ whiteSpace: "normal" }}>{a.details || "—"}</td>
        <td style={{ whiteSpace: "nowrap" }}>{a.deletedOn}</td>
        <td>{a.deletedBy}</td>
        <td className="no-print" style={{ textAlign: "right", whiteSpace: "nowrap" }} onClick={e => e.stopPropagation()}>{actions}</td>
      </tr>
      {open && !a.erased && (
        <tr>
          <td colSpan={7} style={{ background: "#fafaf6", whiteSpace: "normal" }}>
            {a.lines.length ? (
              <ol style={{ margin: "4px 0 4px 18px", padding: 0, fontSize: 13 }}>{a.lines.map((l, i) => <li key={i}>{l}</li>)}</ol>
            ) : <span className="muted">No lines on it.</span>}
          </td>
        </tr>
      )}
    </>
  );
}
