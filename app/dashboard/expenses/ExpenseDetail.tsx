"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ExpenseSummary, SkippedLine, ExpenseLine, CategoryTotal } from "@/lib/expenses";
import { useColumnFilters } from "@/components/ColumnFilter";
import { pkr, dmy, rangeLabel } from "../format";

const SOURCE_LABEL = { purchase: "Purchase", procurement: "Procurement" } as const;

export default function ExpenseDetail({ summary }: { summary: ExpenseSummary }) {
  const [open, setOpen] = useState<string | null>(null);
  const [openSkip, setOpenSkip] = useState<string | null>(null);
  const skippedByReason = useMemo(() => {
    const m = new Map<string, SkippedLine[]>();
    for (const s of summary.skipped) m.set(s.reason, [...(m.get(s.reason) ?? []), s]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [summary.skipped]);
  // Green ▼ filters on the lines (as the Tracker Sale Report's column filters): a tick list where values
  // repeat (category, source, supplier), a search where they don't (description, document, PO, date). With
  // a filter on, each category adds up only its matching lines; the tiles above keep the whole period.
  const allLines = useMemo(() => summary.categories.flatMap(c => c.lines), [summary.categories]);
  const cf = useColumnFilters(allLines, {
    category: { label: "Category", kind: "list", get: (l: ExpenseLine) => l.category },
    source: { label: "Source", kind: "list", get: (l: ExpenseLine) => SOURCE_LABEL[l.source] },
    supplier: { label: "Supplier", kind: "list", get: (l: ExpenseLine) => l.supplier },
    description: { label: "Description", kind: "search", get: (l: ExpenseLine) => l.description },
    ref: { label: "Document", kind: "search", get: (l: ExpenseLine) => [l.ref, l.po] },
    date: { label: "Date", kind: "search", get: (l: ExpenseLine) => dmy(l.date) },
  });
  const categories: CategoryTotal[] = useMemo(() => {
    if (!cf.active) return summary.categories;
    const by = new Map<string, CategoryTotal>();
    for (const l of cf.rows) {
      const c = by.get(l.category) ?? { category: l.category, purchase: 0, procurement: 0, total: 0, lines: [] };
      c[l.source] += l.amount; c.total += l.amount; c.lines.push(l);
      by.set(l.category, c);
    }
    return [...by.values()].sort((a, b) => b.total - a.total);
  }, [cf.active, cf.rows, summary.categories]);
  const shownTotal = categories.reduce((s, c) => s + c.total, 0);
  const max = categories[0]?.total || 0;

  return (
    <>
      <div className="od-zone od-zone-1">
        <div className="od-sec">Expense · {summary.mode === "received" ? "received" : "ordered"} <small>· {rangeLabel(summary.from, summary.to)}</small></div>
        <div className="od-grid">
          <div className="od-tile od-money od-wide">
            <div className="od-label">Total expense</div>
            <div className="od-value">PKR {pkr(summary.total)}</div>
            <div className="od-sub">{summary.mode === "received" ? "Received in the period" : "Ordered in the period"}</div>
          </div>
          <div className="od-tile od-purchase">
            <div className="od-label">Purchase</div>
            <div className="od-value">{pkr(summary.purchase)}</div>
            <div className="od-sub">{summary.mode === "received" ? "Requisitions marked received, on the day marked" : "Requisition lines, on the PR date"}</div>
          </div>
          <div className="od-tile od-proc">
            <div className="od-label">Procurement</div>
            <div className="od-value">{pkr(summary.procurement)}</div>
            <div className="od-sub">{summary.mode === "received" ? "GRR qty × PO rate + tax, on the GRR date" : "PO lines placed, qty × rate + tax, on the PO date"}{summary.procurementEarlierPos > 0 && <> · <b>{pkr(summary.procurementEarlierPos)}</b> on POs placed before this period</>}</div>
          </div>
        </div>
      </div>

      <section className="card od-section">
        <div className="od-section-head">
          <div>
            <div className="od-section-title">By category <span className="od-count">{categories.length}</span></div>
            <div className="od-section-sub">Tap a category to see every line in it.{cf.active && <> Filtered: <b>PKR {pkr(shownTotal)}</b> of {pkr(summary.total)}, {cf.rows.length} of {allLines.length} lines.</>}</div>
          </div>
        </div>
        {allLines.length > 0 && (
          <div className="cf-bar no-print">
            <span className="cf-chips-label">Filter lines:</span>
            {(["category", "source", "supplier", "description", "ref", "date"] as const).map(k => (
              <span key={k} className="cf-bar-item">{({ category: "Category", source: "Source", supplier: "Supplier", description: "Description", ref: "Document", date: "Date" })[k]}{cf.head(k)}</span>
            ))}
          </div>
        )}
        {cf.chips}
        {cf.modal}
        {categories.length === 0 ? <div className="od-empty">{cf.active ? "No line matches the filters." : "No expense in this period."}</div> : (
          <div className="od-cats">
            {categories.map(c => {
              const isOpen = open === c.category;
              return (
                <div key={c.category} className={`od-cat ${isOpen ? "open" : ""}`}>
                  <button type="button" className="od-cat-head" onClick={() => setOpen(isOpen ? null : c.category)} aria-expanded={isOpen}>
                    <div className="od-cat-name">
                      <span>{c.category}</span>
                      <span className="od-cat-total">{pkr(c.total)}</span>
                    </div>
                    <div className="od-bar-fill"><span style={{ width: `${max > 0 ? Math.max(1, (c.total / max) * 100) : 0}%` }} /></div>
                    <div className="od-cat-split">
                      {c.purchase !== 0 && <span>Purchase {pkr(c.purchase)}</span>}
                      {c.procurement !== 0 && <span>Procurement {pkr(c.procurement)}</span>}
                      <span>{shownTotal > 0 ? ((c.total / shownTotal) * 100).toFixed(1) : "0.0"}%</span>
                      <span>{c.lines.length} line{c.lines.length === 1 ? "" : "s"} {isOpen ? "▴" : "▾"}</span>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="od-lines">
                      {c.lines.map((l, i) => (
                        <Link key={i} href={l.href} className="od-line">
                          <div className="od-row-main">
                            <div className="od-row-title">{l.description || "—"}</div>
                            <div className="od-row-meta">{l.ref} · {SOURCE_LABEL[l.source]} · {dmy(l.date)}{l.po && <> · {l.po}{l.poDate ? ` of ${dmy(l.poDate)}` : ""}</>}</div>
                            {l.calc && <div className="od-row-meta od-calc">{l.calc}</div>}
                          </div>
                          <div className="od-line-amt">{pkr(l.amount)}</div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {skippedByReason.length > 0 && (
        <section className="card od-section">
          <div className="od-section-head">
            <div>
              <div className="od-section-title">Not counted <span className="od-count">{summary.skipped.length}</span></div>
              <div className="od-section-sub">These lines are left out of the total. Fix the document and it will be counted.</div>
            </div>
          </div>
          <div className="od-cats">
            {skippedByReason.map(([reason, rows]) => {
              const isOpen = openSkip === reason;
              return (
                <div key={reason} className={`od-cat ${isOpen ? "open" : ""}`}>
                  <button type="button" className="od-cat-head" onClick={() => setOpenSkip(isOpen ? null : reason)} aria-expanded={isOpen}>
                    <div className="od-cat-name"><span>{reason}</span><span className="od-cat-total">{rows.length} {isOpen ? "▴" : "▾"}</span></div>
                  </button>
                  {isOpen && (
                    <div className="od-lines">
                      {rows.map((l, i) => (
                        <Link key={i} href={l.href} className="od-line">
                          <div className="od-row-main">
                            <div className="od-row-title">{l.description || "—"}</div>
                            <div className="od-row-meta">{l.ref} · {SOURCE_LABEL[l.source]}{l.date ? ` · ${dmy(l.date)}` : ""}</div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
