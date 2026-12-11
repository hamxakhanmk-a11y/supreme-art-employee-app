"use client";
// Excel-style column filters, the way the Tracker's Sale Report has them: a small green ▼ beside a column's
// heading (darker and bolder while a filter is on), opening one of two pickers:
//   - "list": a tick list of the values in that column (search box, Select all; a ticked row goes green).
//     For columns whose values repeat — supplier, department, status, vehicle.
//   - "search": type part of a value and the values that really exist drop down; tick several, or apply the
//     text itself ("contains"). A search that matches nothing can't be applied, so a typo can't empty the
//     table. For near-unique columns — numbers, dates, descriptions.
// A picker lists the values of the rows on screen with that column's own filter lifted (Excel's rule).
// Every filter that's on shows as a chip above the table, each with its ×, and Reset all clears them.
// Filters live while the page is open and start empty when it is opened again.
//
//   const cf = useColumnFilters(rows, { supplier: { label: "Supplier", kind: "list", get: r => r.supplier }, ... });
//   cf.rows      → the rows that pass (use for the table, totals, Excel)
//   cf.head(key) → the ▼ button, placed after the heading's text
//   cf.chips     → the "Filters on:" bar;  cf.modal → the open picker (render once, anywhere)
import { useEffect, useMemo, useState, type ReactNode } from "react";

type Raw = string | number | null | undefined;
export type ColFilterDef<T> = {
  label: string;
  kind: "list" | "search";
  /** The cell's value(s) as shown — an array when a cell holds several (two GRR numbers, two POs…). */
  get: (row: T) => Raw | Raw[];
};
type FilterValue = string[] | string;   // ticked values, or (search only) the text a value must contain

export const BLANK = "(Blank)";
const norm = (v: Raw) => String(v ?? "").trim();
function valuesOf<T>(def: ColFilterDef<T>, row: T): string[] {
  const raw = def.get(row);
  return (Array.isArray(raw) ? raw : [raw]).map(norm).filter(Boolean);
}
const isOn = (f: FilterValue | undefined) => (Array.isArray(f) ? f.length > 0 : !!(f && f.trim()));
function passes<T>(def: ColFilterDef<T>, row: T, f: FilterValue): boolean {
  const vals = valuesOf(def, row);
  if (Array.isArray(f)) {
    if (!f.length) return true;
    return (vals.length ? vals : [BLANK]).some(v => f.includes(v));
  }
  const q = f.trim().toLowerCase();
  return !q || vals.some(v => v.toLowerCase().includes(q));
}
// Dates sort as dates (dd/mm/yyyy, dd/mm/yy), numbers as numbers, the rest A–Z; "(Blank)" last.
function sortKey(v: string) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(v);
  if (!m) return v;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}${m[2].padStart(2, "0")}${m[1].padStart(2, "0")}`;
}
const optionOrder = (a: string, b: string) =>
  a === BLANK ? 1 : b === BLANK ? -1 : sortKey(a).localeCompare(sortKey(b), undefined, { numeric: true, sensitivity: "base" });
const shortList = (vals: string[]) => (vals.length > 3 ? `${vals.slice(0, 3).join(", ")} +${vals.length - 3} more` : vals.join(", "));

export function useColumnFilters<T, K extends string>(rows: T[], defs: Record<K, ColFilterDef<T>>) {
  const [filters, setFilters] = useState<Partial<Record<K, FilterValue>>>({});
  const [openKey, setOpenKey] = useState<K | null>(null);
  const keys = Object.keys(defs) as K[];
  const on = keys.filter(k => isOn(filters[k]));

  const filtered = on.length ? rows.filter(r => on.every(k => passes(defs[k], r, filters[k]!))) : rows;

  // The values a picker offers: from the rows passing every other column's filter.
  const optionsFor = (k: K) => {
    const set = new Set<string>();
    let blank = false;
    for (const r of rows) {
      if (!on.every(o => o === k || passes(defs[o], r, filters[o]!))) continue;
      const vals = valuesOf(defs[k], r);
      if (!vals.length) blank = true;
      vals.forEach(v => set.add(v));
    }
    const list = [...set].sort(optionOrder);
    if (blank && defs[k].kind === "list") list.push(BLANK);
    return list;
  };

  const setFilter = (k: K, v: FilterValue) => setFilters(prev => {
    const next = { ...prev };
    if (isOn(v)) next[k] = v; else delete next[k];
    return next;
  });

  const head = (k: K) => {
    const active = isOn(filters[k]);
    return (
      <button type="button" className={`cf-btn${active ? " on" : ""}`} aria-label={`Filter ${defs[k].label}`}
        title={active ? `Filtered — click to change (${defs[k].label})` : `Filter ${defs[k].label}`}
        onClick={e => { e.stopPropagation(); setOpenKey(k); }}>▼</button>
    );
  };

  const chips: ReactNode = on.length > 0 && (
    <div className="cf-chips no-print">
      <span className="cf-chips-label">Filters on:</span>
      {on.map(k => {
        const f = filters[k]!;
        const text = Array.isArray(f) ? `${defs[k].label}: ${shortList(f)}` : `${defs[k].label} contains "${f}"`;
        return (
          <span key={k} className="cf-chip">
            <button type="button" className="cf-chip-text" onClick={() => setOpenKey(k)} title="Change this filter">{text}</button>
            <button type="button" className="cf-chip-x" onClick={() => setFilter(k, [])} aria-label={`Clear the ${defs[k].label} filter`} title="Clear this filter">×</button>
          </span>
        );
      })}
      <button type="button" className="btn btn-xs" onClick={() => setFilters({})} title="Clear every column filter">↺ Reset all</button>
    </div>
  );

  const modal: ReactNode = openKey && (
    defs[openKey].kind === "list"
      ? <ListPicker key={openKey} label={defs[openKey].label} options={optionsFor(openKey)}
          current={Array.isArray(filters[openKey]) ? filters[openKey] as string[] : []}
          onApply={v => { setFilter(openKey, v); setOpenKey(null); }} onClose={() => setOpenKey(null)} />
      : <SearchPicker key={openKey} label={defs[openKey].label} values={optionsFor(openKey)} current={filters[openKey] ?? ""}
          onApply={v => { setFilter(openKey, v); setOpenKey(null); }} onClose={() => setOpenKey(null)} />
  );

  return { rows: filtered, head, chips, modal, active: on.length, reset: () => setFilters({}) };
}

function Shell({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="cf-pop-bg no-print" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cf-pop" role="dialog" aria-label={title}>
        <div className="cf-pop-title">{title}</div>
        {children}
        <div className="cf-pop-actions">{actions}</div>
      </div>
    </div>
  );
}

// A tick list of the column's values. Ticking none, or every one, is no filter.
function ListPicker({ label, options, current, onApply, onClose }: {
  label: string; options: string[]; current: string[]; onApply: (v: string[]) => void; onClose: () => void;
}) {
  const [checked, setChecked] = useState<Set<string>>(() => new Set(current.filter(v => options.includes(v))));
  const [q, setQ] = useState("");
  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter(o => o.toLowerCase().includes(s)) : options;
  }, [options, q]);
  const allVisible = visible.length > 0 && visible.every(o => checked.has(o));
  const toggle = (o: string, v: boolean) => setChecked(prev => { const n = new Set(prev); if (v) n.add(o); else n.delete(o); return n; });
  const toggleAll = (v: boolean) => setChecked(prev => { const n = new Set(prev); visible.forEach(o => (v ? n.add(o) : n.delete(o))); return n; });
  const apply = () => onApply(checked.size === options.length ? [] : options.filter(o => checked.has(o)));
  return (
    <Shell title={`Filter: ${label}`} onClose={onClose} actions={<>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" onClick={apply}>Apply</button>
    </>}>
      {options.length === 0 ? <div className="cf-empty">No values to filter yet.</div> : <>
        <input className="cf-input" value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${label}…`} autoFocus
          onKeyDown={e => { if (e.key === "Enter") apply(); }} />
        <div className="cf-list">
          <label className="cf-opt cf-opt-all">
            <input type="checkbox" checked={allVisible} onChange={e => toggleAll(e.target.checked)} /> (Select all)
          </label>
          {visible.map(o => (
            <label key={o} className={`cf-opt${checked.has(o) ? " on" : ""}`}>
              <input type="checkbox" checked={checked.has(o)} onChange={e => toggle(o, e.target.checked)} /> <span>{o}</span>
            </label>
          ))}
          {visible.length === 0 && <div className="cf-empty">No matches.</div>}
        </div>
      </>}
    </Shell>
  );
}

// Type to find: the column's values containing the text drop down; tick several, or apply the text itself.
function SearchPicker({ label, values, current, onApply, onClose }: {
  label: string; values: string[]; current: FilterValue; onApply: (v: FilterValue) => void; onClose: () => void;
}) {
  const [q, setQ] = useState(Array.isArray(current) ? "" : current);
  const [picked, setPicked] = useState<string[]>(Array.isArray(current) ? current.filter(v => values.includes(v)) : []);
  const s = q.trim().toLowerCase();
  const hits = s ? values.filter(v => v.toLowerCase().includes(s)) : [];
  const shown = hits.slice(0, 60);
  const cannot = !!s && hits.length === 0 && picked.length === 0;
  const apply = () => {
    if (picked.length) return onApply(picked);
    if (cannot) return;
    onApply(q.trim());
  };
  const mark = (v: string) => {
    const i = v.toLowerCase().indexOf(s);
    return i < 0 || !s ? v : <>{v.slice(0, i)}<b className="cf-hit">{v.slice(i, i + s.length)}</b>{v.slice(i + s.length)}</>;
  };
  return (
    <Shell title={`Search: ${label}`} onClose={onClose} actions={<>
      <button type="button" className="btn" onClick={() => onApply("")}>Clear</button>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" onClick={apply} disabled={cannot}
        title="Filter to every value containing what you typed">{picked.length ? `Apply (${picked.length} ticked)` : "Apply"}</button>
    </>}>
      <input className="cf-input" value={q} onChange={e => setQ(e.target.value)} placeholder={`Type part of the ${label}…`} autoFocus
        onKeyDown={e => { if (e.key === "Enter") apply(); }} />
      {picked.length > 0 && (
        <div className="cf-picked">
          <div className="cf-picked-label">Ticked ({picked.length})</div>
          {picked.map(v => (
            <span key={v} className="cf-chip"><span className="cf-chip-text">{v}</span>
              <button type="button" className="cf-chip-x" onClick={() => setPicked(p => p.filter(x => x !== v))} aria-label={`Untick ${v}`}>×</button></span>
          ))}
        </div>
      )}
      {shown.length > 0 && (
        <div className="cf-list">
          {shown.map(v => (
            <label key={v} className={`cf-opt${picked.includes(v) ? " on" : ""}`}>
              <input type="checkbox" checked={picked.includes(v)} onChange={e => setPicked(p => e.target.checked ? [...p.filter(x => x !== v), v] : p.filter(x => x !== v))} />
              <span>{mark(v)}</span>
            </label>
          ))}
          {hits.length > shown.length && <div className="cf-more">+ {hits.length - shown.length} more — keep typing to narrow</div>}
        </div>
      )}
      {cannot && <div className="cf-none">Nothing in this column matches &quot;{q.trim()}&quot;.</div>}
      {!s && picked.length === 0 && <div className="cf-empty">Start typing — the {label.toLowerCase()} values that exist drop down.</div>}
    </Shell>
  );
}
