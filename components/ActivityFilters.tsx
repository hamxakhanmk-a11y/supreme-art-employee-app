"use client";
// Activity Log search and type: the list filters as you type (a moment after the last key) and as soon as a
// type is picked — no Filter button. Kept in the address, so a reload or a shared link shows the same list.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

export default function ActivityFilters({ q, type, types }: { q: string; type: string; types: { value: string; label: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(q);
  const first = useRef(true);
  const go = (nq: string, nt: string) => {
    const p = new URLSearchParams();
    if (nq.trim()) p.set("q", nq.trim());
    if (nt) p.set("type", nt);
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => go(text, type), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0, flexWrap: "wrap" }}>
      <input value={text} onChange={e => setText(e.target.value)} placeholder="🔍  Search what was done, or who…" style={{ width: 260 }}
        aria-label="Search the Activity Log" />
      <select value={type} onChange={e => go(text, e.target.value)} style={{ width: 170 }} aria-label="Type of activity">
        {types.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      {(text || type) && <button type="button" className="btn btn-sm" onClick={() => { setText(""); go("", ""); }}>Clear</button>}
    </div>
  );
}
