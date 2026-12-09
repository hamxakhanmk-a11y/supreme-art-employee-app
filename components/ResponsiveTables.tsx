"use client";
import { useEffect } from "react";

// Phone view of list-style tables. A table marked className="m-cards" shows as it always has on a computer; on a
// phone (see "Card tables" in globals.css) each row becomes a card - the row's main cell as its heading and the
// other cells as small "label: value" pairs - which is how the big international apps (Shopify, Stripe, Xero…) show
// lists on a phone, instead of a wide table the person has to scroll sideways through.
//
// The labels come from the table's own header: this copies each column's heading onto its cells as data-label,
// so no page has to repeat its headings. It runs again whenever the page changes (filters, sorting, new rows).
// Rows that are one cell across the table (an empty-state message, a group heading) get data-mspan and show full width.
export default function ResponsiveTables() {
  useEffect(() => {
    let raf = 0;
    const label = () => {
      raf = 0;
      document.querySelectorAll<HTMLTableElement>("table.m-cards").forEach(labelTable);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(label); };
    // Start once the page has loaded and the browser is idle, so the labels are not added to server-drawn HTML that
    // React is still hydrating (it would warn that the HTML differs).
    const mo = new MutationObserver(schedule);
    let idle = 0;
    const start = () => {
      label();
      mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    const whenIdle = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      idle = ric ? ric(start, { timeout: 1500 }) : window.setTimeout(start, 300);
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => {
      window.removeEventListener("load", whenIdle);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (cic) cic(idle); else window.clearTimeout(idle);
      mo.disconnect(); if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}

function labelTable(table: HTMLTableElement) {
  const headRows = table.tHead?.rows;
  if (!headRows || headRows.length === 0) return;
  // The last header row names the columns (an upper row may only group them).
  const heads: string[] = [];
  for (const th of Array.from(headRows[headRows.length - 1].cells)) {
    const text = (th.getAttribute("data-label") ?? th.textContent ?? "").replace(/[▲▼↑↓⇅]/g, "").replace(/\s+/g, " ").trim();
    for (let i = 0; i < Math.max(1, th.colSpan); i++) heads.push(text);
  }
  const cols = heads.length;
  const rows: HTMLTableRowElement[] = [];
  for (const body of Array.from(table.tBodies)) rows.push(...Array.from(body.rows));
  if (table.tFoot) rows.push(...Array.from(table.tFoot.rows));
  // carry[c] = how many more rows column c is still taken by a cell above with rowSpan.
  const carry: number[] = new Array(cols).fill(0);
  for (const tr of rows) {
    const cells = Array.from(tr.cells);
    // A data attribute, not a class: React owns className and would drop an added class on its next render.
    const span = cells.length === 1 && cols > 1;
    if (span !== tr.hasAttribute("data-mspan")) tr.toggleAttribute("data-mspan", span);
    let col = 0;
    for (const td of cells) {
      while (col < cols && carry[col] > 0) col++;
      if (!td.hasAttribute("data-label-fixed")) {
        const l = heads[col] ?? "";
        if (td.getAttribute("data-label") !== l) td.setAttribute("data-label", l);
      }
      const w = Math.max(1, td.colSpan);
      for (let i = 0; i < w && col + i < cols; i++) carry[col + i] = Math.max(carry[col + i], td.rowSpan);
      col += w;
    }
    for (let c = 0; c < cols; c++) if (carry[c] > 0) carry[c]--;
  }
}
