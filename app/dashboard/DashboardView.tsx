"use client";
// The Super Admin dashboard, in the Tracker CEO dashboard's way: small tiles (a label, the figure, a short line)
// grouped in bands, and each tile's details in a pop-up from its "See more" button, so the page stays one screen.
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { CnicAlert, LateComer, DaysOff, CardOut, GoodsIn } from "@/lib/ownerDashboard";
import type { RateIncrease } from "@/lib/rateChanges";
import type { ProcurementCheck, Ledger, DocRef, CheckLine } from "@/lib/procurementCheck";
import type { OutNow } from "@/lib/stationServer";
import { formatLate } from "@/lib/attendance";
import RangePicker from "./RangePicker";
import { pkr, dmy, monthLabel } from "./format";

export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };
export type Range = { from: string; to: string };
type CategoryRow = { category: string; total: number; purchase: number; procurement: number; lines: number };
type VehicleRow = { id: number; vehicleNo: string; vehicleName: string; driver: string; destination: string; at: string; since: string };
export interface DashData {
  expRange: Range; attRange: Range; procRange: Range; received: boolean; today: string;   // received: Expense shows Received, else Ordered
  exp: Loaded<{ total: number; purchase: number; procurement: number; earlierPos: number; skipped: number; categories: CategoryRow[] }>;
  cnic: Loaded<CnicAlert[]>;
  late: Loaded<LateComer[]>;
  lateToday: Loaded<LateComer[]>;
  off: Loaded<DaysOff[]>;
  people: Loaded<(OutNow & { at: string; since: string })[]>;
  vehicles: Loaded<VehicleRow[]>;
  cards: Loaded<CardOut[]>;
  rates: Loaded<RateIncrease[]>;   // PO rate increases on POs placed in the last month
  ratesFrom: string;               // that month's first day
  goods: Loaded<GoodsIn[]>;        // POs marked received in the Expense period, plus any still waiting for a GRR
  check: Loaded<ProcurementCheck> | null; // demands → POs → GRRs for the Procurement check's period; null: not this user's (Super Admin only)
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const rate = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const pct = (n: number) => `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10}%`;

export default function DashboardView({ data }: { data: DashData }) {
  const { expRange: er, attRange: ar, procRange: pr, received, today, exp, cnic, late, lateToday, off, people, vehicles, cards, rates, ratesFrom, goods, check } = data;
  // Each band's period is kept in the address under its own names, next to the other bands'.
  const recv: Record<string, string> = received ? { erecv: "1" } : {};
  const procParams = { pfrom: pr.from, pto: pr.to };
  const expKeep = { afrom: ar.from, ato: ar.to, ...procParams, ...recv }, attKeep = { efrom: er.from, eto: er.to, ...procParams, ...recv };
  const procKeep = { efrom: er.from, eto: er.to, afrom: ar.from, ato: ar.to, ...recv };
  const router = useRouter(), pathname = usePathname();
  const setReceived = (on: boolean) => {
    if (on === received) return;
    const q = new URLSearchParams({ efrom: er.from, eto: er.to, afrom: ar.from, ato: ar.to, ...procParams });
    if (on) q.set("erecv", "1");
    router.push(`${pathname}?${q}`, { scroll: false });
  };
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const expLink = `/dashboard/expenses?from=${er.from}&to=${er.to}${received ? "&recv=1" : ""}`;
  const details: Record<string, { fam: string; label: string; body: () => ReactNode }> = {};
  const tile = (key: string, fam: string, label: string, l: Loaded<unknown>, value: (d: any) => ReactNode, sub: (d: any) => ReactNode, more?: (d: any) => ReactNode, wide?: boolean) => {
    if (l.ok && more) details[key] = { fam, label, body: () => more(l.data) };
    return (
      <div key={key} className={`od-tile od-${fam}${wide ? " od-wide" : ""}`}>
        <div className="od-label">{label}</div>
        <div className="od-value">{l.ok ? value(l.data) : "—"}</div>
        <div className="od-sub">{l.ok ? sub(l.data) : "Could not load"}</div>
        {l.ok && more && <div className="od-foot"><button type="button" className="od-more" onClick={() => setOpen(key)}>See more ›</button></div>}
      </div>
    );
  };
  const catList = (rows: CategoryRow[], pick: (c: CategoryRow) => number, empty: string) => {
    const r = rows.filter(c => pick(c) !== 0).sort((a, b) => pick(b) - pick(a));
    return r.length ? <List>{r.map(c => <Row key={c.category} left={c.category} right={pkr(pick(c))} />)}</List> : <div className="od-sub">{empty}</div>;
  };
  const expMore = (key: "total" | "purchase" | "procurement") => (d: Extract<DashData["exp"], { ok: true }>["data"]) => (
    <>
      {received && key !== "purchase" && d.procurement > 0 && (
        <div className="od-sub od-split">
          Procurement counts goods by the day they arrived (GRR date). Of {pkr(d.procurement)}: <b>{pkr(d.procurement - d.earlierPos)}</b> against POs placed in this period,
          {" "}<b>{pkr(d.earlierPos)}</b> against POs placed before it. The Supplier Directory’s Received only shows these same lines.
        </div>
      )}
      {!received && key !== "purchase" && d.procurement > 0 && (
        <div className="od-sub od-split">
          Procurement counts the POs placed in this period at their full value (qty × rate + tax), whether the goods have arrived or not — the Supplier Directory’s Every order total for the same dates.
        </div>
      )}
      {catList(d.categories, c => c[key], "No expense in this period")}
      {d.skipped > 0 && <div className="od-sub od-note">{plural(d.skipped, "line")} could not be counted (no value, no PO rate…) — listed on the full page.</div>}
      <Link href={expLink} className="od-poplink">Full detail by category, every line ›</Link>
    </>
  );
  const emp = (id: number, name: string, code: string) => <><Link href={`/employees/${id}`}>{name}</Link> <span className="od-dim">{code}</span></>;
  const expired = cnic.ok ? cnic.data.filter(c => c.daysLeft < 0).length : 0;

  // Read once the tiles above have been laid out, since laying them out is what fills `details`.
  const popUp = () => {
    const pop = open ? details[open] : null;
    return pop && (
      <div className="od-pop-bg" onClick={e => { if (e.target === e.currentTarget) setOpen(null); }}>
        <div className={`od-pop od-${pop.fam}`} role="dialog" aria-label={pop.label}>
          <div className="od-pop-top"><b>{pop.label}</b><button type="button" className="od-pop-x" onClick={() => setOpen(null)} title="Close">✕</button></div>
          <div className="od-pop-body">{pop.body()}</div>
        </div>
      </div>
    );
  };
  return (
    <div className="fade-up od">
      <div className="od-zones">
      <div className="od-zone od-zone-1">
        <div className="od-sec">Expense</div>
        <div className="od-bar-row">
          <RangePicker from={er.from} to={er.to} today={today} fromKey="efrom" toKey="eto" keep={expKeep} />
          <div className="od-seg" role="group" aria-label="Ordered or received">
            <button type="button" className={received ? "" : "on"} aria-pressed={!received} onClick={() => setReceived(false)}
              title="What was ordered in the period: requisitions raised and POs placed">Ordered</button>
            <button type="button" className={received ? "on" : ""} aria-pressed={received} onClick={() => setReceived(true)}
              title="What came in during the period: requisitions marked received and goods received on GRRs, from POs of any month">Received</button>
          </div>
        </div>
        <div className="od-grid">
          {tile("exp-total", "money", "Total expense", exp, d => `PKR ${pkr(d.total)}`,
            d => <>{received ? "Received in the period" : "Ordered in the period"}{d.skipped > 0 && <> · <b className="od-warn-text">{d.skipped} not counted</b></>}</>, expMore("total"), true)}
          {tile("exp-purchase", "purchase", "Purchase", exp, d => pkr(d.purchase), () => (received ? "marked received" : "requisitions raised"), expMore("purchase"))}
          {tile("exp-proc", "proc", "Procurement", exp, d => pkr(d.procurement), d => (received ? (d.earlierPos > 0 ? `on GRRs · ${pkr(d.earlierPos)} on earlier POs` : "received on GRRs") : "POs placed"), expMore("procurement"))}
          {tile("rates", rates.ok && rates.data.length ? "out" : "calm", "PO rate increases", rates, d => d.length,
            (d: RateIncrease[]) => (d.length ? <>last month · up to <b>+{pct(d[0].pct)}</b></> : "none in the last month"), (d: RateIncrease[]) => (
            <><div className="od-sub">Products on POs placed from {dmy(ratesFrom)} to {dmy(today)} at a higher rate than their previous PO — any supplier, same unit, rate before tax. Each stays here a month, whatever the Expense dates are. Procurement only.</div>
              {d.length ? <List>{d.map(r => <Row key={`${r.now.poId}-${r.product}`}
                left={<><Link href={`/procurement/po/${r.now.poId}`}>{r.product}</Link>{r.uom ? <span className="od-dim"> · per {r.uom}</span> : null}
                  <div className="od-dim od-rate-was">was {rate(r.before.rate)} on {r.before.po}, {dmy(r.before.date)}{r.before.supplier ? ` · ${r.before.supplier}` : ""}</div>
                  <div className="od-dim od-rate-was">now {rate(r.now.rate)} on {r.now.po}, {dmy(r.now.date)}{r.now.supplier ? ` · ${r.now.supplier}` : ""}</div></>}
                right={<span className="od-red">{rate(r.before.rate)} → {rate(r.now.rate)} · +{pct(r.pct)}</span>} />)}</List>
                : <div className="od-sub">No product was ordered at a higher rate in the last month.</div>}</>
          ), true)}
          {tile("goods", "proc", "Goods received", goods, (d: GoodsIn[]) => d.filter(g => g.inRange).length,
            (d: GoodsIn[]) => {
              const todayN = d.filter(g => g.receivedAt === today).length, waiting = d.filter(g => g.grr === "todo").length;
              return <>{todayN ? <><b>{todayN} today</b> · </> : null}{waiting ? <b className="od-warn-text">{waiting} waiting for GRR</b> : "all on GRRs"}</>;
            }, (d: GoodsIn[]) => {
              const grrText = { todo: "GRR to make", part: "GRR part done", done: "GRR done" } as const;
              const row = (g: GoodsIn) => <Row key={g.poId}
                left={<><Link href={`/procurement/po/${g.poId}`}>PO {g.po}</Link>{g.supplier ? <span className="od-dim"> · {g.supplier}</span> : null}
                  <div className="od-dim od-rate-was">{g.items}</div></>}
                right={<span className={g.grr === "todo" ? "od-red" : g.grr === "part" ? "od-amber" : ""}>{g.receivedAt === today ? "today" : dmy(g.receivedAt)} · {grrText[g.grr]}</span>} />;
              const inRange = d.filter(g => g.inRange), older = d.filter(g => !g.inRange);
              return <>
                <div className="od-sub">POs whose goods were marked received on the PO tab from {dmy(er.from)} to {dmy(er.to)} — known the day they arrive, before the GRR.</div>
                {inRange.length ? <List>{inRange.map(row)}</List> : <div className="od-sub">Nothing marked received in this period.</div>}
                {older.length > 0 && <><div className="od-sub od-split">Received earlier, still waiting for a GRR:</div><List>{older.map(row)}</List></>}
                <Link href="/procurement/po" className="od-poplink">Purchase orders ›</Link>
              </>;
            })}
        </div>
      </div>

      <div className="od-zone od-zone-2">
        <div className="od-sec">Attendance <small>· Late today and CNIC are as of today</small></div>
        <RangePicker from={ar.from} to={ar.to} today={today} fromKey="afrom" toKey="ato" keep={attKeep} />
        <div className="od-grid">
          {tile("late", "late", "Late comers", late, d => d.length, d => `${plural(d.reduce((t: number, r: LateComer) => t + r.days, 0), "late day")}`, (d: LateComer[]) => (
            <><div className="od-sub">Checked in after 08:10 — most late days first.</div>
              {d.length ? <List>{d.map(r => <Row key={r.id} left={emp(r.id, r.name, r.empCode)} right={`${plural(r.days, "day")} · ${formatLate(r.minutes)}`} />)}</List> : <div className="od-sub">Nobody came late.</div>}</>
          ))}
          {tile("late-today", lateToday.ok && lateToday.data.length ? "late" : "calm", "Late today", lateToday, d => d.length, () => dmy(today), (d: LateComer[]) => (
            d.length ? <List>{[...d].sort((a, b) => b.minutes - a.minutes).map(r => <Row key={r.id} left={emp(r.id, r.name, r.empCode)} right={formatLate(r.minutes)} />)}</List> : <div className="od-sub">Nobody late today.</div>
          ))}
          {tile("off", off.ok && off.data.length ? "out" : "calm", "> 2 days off", off, d => d.length, () => "absent + leave, a month", (d: DaysOff[]) => (
            <><div className="od-sub">More than 2 days Absent or on Leave in one month. Holidays, week-offs and half-days are not counted.</div>
              {d.length ? <List>{d.map(r => <Row key={`${r.id}-${r.month}`} left={<>{emp(r.id, r.name, r.empCode)} <span className="od-dim">· {monthLabel(r.month)}</span></>} right={`${r.total} days (${[r.absent && `${r.absent} absent`, r.leave && `${r.leave} leave`].filter(Boolean).join(", ")})`} />)}</List> : <div className="od-sub">Nobody.</div>}</>
          ))}
          {tile("cnic", expired ? "out" : "cnic", "CNIC expiry", cnic, d => d.length, () => (expired ? `${expired} expired` : "within 90 days"), (d: CnicAlert[]) => (
            <><div className="od-sub">Active employees whose CNIC has expired or expires within 90 days.</div>
              {d.length ? <List>{d.map(r => <Row key={r.id} left={emp(r.id, r.name, r.empCode)}
                right={<span className={r.daysLeft <= 0 ? "od-red" : r.daysLeft <= 30 ? "od-amber" : ""}>{r.daysLeft < 0 ? `expired ${-r.daysLeft}d ago` : r.daysLeft === 0 ? "expires today" : `${r.daysLeft}d left`} · {dmy(r.expiry)}</span>} />)}</List> : <div className="od-sub">No CNIC expires in the next 90 days.</div>}</>
          ))}
        </div>
      </div>

      <div className="od-zone od-zone-3">
        <div className="od-sec">Outside <small>· right now</small></div>
        <div className="od-grid">
          {tile("people", "people", "Employees out", people, d => d.length, (d: (OutNow & { at: string; since: string })[]) => `${d.filter(r => r.type === "official").length} official · ${d.filter(r => r.type !== "official").length} personal`, (d: (OutNow & { at: string; since: string })[]) => (
            <>{d.length ? <List>{d.map(r => <Row key={r.id} left={<>{emp(r.employeeId, r.name, r.empCode)} <span className="od-dim">· {r.type === "official" ? "Official" : "Personal"}{r.reason ? ` · ${r.reason}` : ""}</span></>} right={`out ${r.at} · ${r.since}`} />)}</List> : <div className="od-sub">Everyone is inside.</div>}
              <Link href="/station/out" className="od-poplink">Who&apos;s Out ›</Link></>
          ))}
          {tile("vehicles", "vehicle", "Vehicles out", vehicles, d => d.length, () => "on a trip", (d: VehicleRow[]) => (
            <>{d.length ? <List>{d.map(r => <Row key={r.id} left={<>{r.vehicleNo}{r.vehicleName ? ` · ${r.vehicleName}` : ""} <span className="od-dim">· {[r.driver, r.destination].filter(Boolean).join(" · ")}</span></>} right={`out ${r.at} · ${r.since}`} />)}</List> : <div className="od-sub">All vehicles are in.</div>}
              <Link href="/station/out" className="od-poplink">Who&apos;s Out ›</Link></>
          ))}
          {tile("cards", "card", "PSO cards out", cards, d => d.length, () => "with a driver", (d: CardOut[]) => (
            <>{d.length ? <List>{d.map(r => <Row key={r.id} left={<>Card {r.sn} <span className="od-dim">· {r.holder}{r.vehicleNo ? ` · ${r.vehicleNo}` : ""}</span></>} right={r.since ? `since ${dmy(r.since)}${r.sinceTime ? " " + r.sinceTime : ""}` : ""} />)}</List> : <div className="od-sub">All cards are in the drawer.</div>}
              <Link href="/station/pso" className="od-poplink">PSO Cards ›</Link></>
          ))}
        </div>
      </div>

      </div>

      {check && <div className="od-zone od-zone-4">
        <div className="od-sec">Procurement check <small>· demands, POs and GRRs tallied for the period, the way it&apos;s done by hand</small></div>
        <RangePicker from={pr.from} to={pr.to} today={today} fromKey="pfrom" toKey="pto" keep={procKeep} />
        {check.ok ? (() => {
          const c = check.data;
          const openList = (line: CheckLine, ledger: Ledger) => {
            const key = `chk-${line.key}`;
            details[key] = { fam: "proc", label: `${ledger.title} · ${line.label} (${line.count})`, body: () => (
              <><div className="od-sub">{line.hint} — {dmy(pr.from)} to {dmy(pr.to)}.</div>
                <List>{line.items.map(it => <Row key={`${it.kind}-${it.id}`} left={<DocLink d={it} />} right={<span className="od-dim">{it.note || ""}</span>} />)}</List></>
            ) };
            return key;
          };
          return (
            <div className="od-check">
              {[c.demandToPo, c.poToGrr].map(ledger => (
                <div key={ledger.title} className={`od-ledger${ledger.balanced ? "" : " off"}`}>
                  <div className="od-ledger-head">
                    <b>{ledger.title}</b>
                    {ledger.balanced
                      ? <span className="od-ok">✓ Balanced</span>
                      : <span className="od-bad">✕ Off by {Math.abs(ledger.computed - ledger.actual)}</span>}
                  </div>
                  {ledger.lines.map(line => {
                    const clickable = line.items.length > 0;
                    const key = clickable ? openList(line, ledger) : "";
                    const sign = line.op === "minus" ? "−" : line.op === "plus" ? "+" : line.op === "equals" ? "=" : "";
                    const cls = `od-ll od-ll-${line.op}${line.count === 0 && (line.op === "minus" || line.op === "plus") ? " zero" : ""}`;
                    const inner = <><span className="od-ll-sign">{sign}</span><span className="od-ll-label">{line.label}</span><span className="od-ll-n">{line.count}</span></>;
                    return clickable
                      ? <button key={line.key} type="button" className={`${cls} link`} onClick={() => setOpen(key)} title={`${line.hint} — click to see them`}>{inner}</button>
                      : <div key={line.key} className={cls} title={line.hint || undefined}>{inner}</div>;
                  })}
                  <div className={ledger.balanced ? "od-ledger-foot" : "od-ledger-foot off"}>
                    {ledger.balanced
                      ? <>Matches the <b>{ledger.actual}</b> {ledger.actualLabel} — the same count the {ledger.title.endsWith("GRR") ? "GRR" : "PO"} tab shows for these dates.</>
                      : <>The {ledger.actualLabel} come to <b>{ledger.actual}</b>, the steps to <b>{ledger.computed}</b>.</>}
                  </div>
                </div>
              ))}
              <div className="od-ledger">
                <div className="od-ledger-head"><b>Needs a look</b>{c.issues.length ? <span className="od-bad">{c.issues.reduce((s, i) => s + i.items.length, 0)}</span> : <span className="od-ok">✓ Nothing</span>}</div>
                {c.issues.length === 0
                  ? <div className="od-sub" style={{ padding: "4px 2px" }}>No document in this period breaks the chain: every PO&apos;s demand and every GRR&apos;s PO is on the list, and no cancelled demand has a PO.</div>
                  : c.issues.map(issue => {
                    const key = `chk-${issue.key}`;
                    details[key] = { fam: "proc", label: `Needs a look · ${issue.label}`, body: () => (
                      <><div className="od-sub">{issue.hint}.</div>
                        <List>{issue.items.map(it => <Row key={`${it.kind}-${it.id}`} left={<DocLink d={it} />} right={<span className="od-dim">{it.note || ""}</span>} />)}</List></>
                    ) };
                    return <button key={issue.key} type="button" className="od-ll od-ll-issue link" onClick={() => setOpen(key)} title={issue.hint}>
                      <span className="od-ll-sign">!</span><span className="od-ll-label">{issue.label}</span><span className="od-ll-n">{issue.items.length}</span></button>;
                  })}
                <div className="od-ledger-foot">
                  On the tabs for {dmy(pr.from)} – {dmy(pr.to)}: Demand {c.tabs.demands} (PO made {c.tabs.demandsWithPo} · No PO {c.tabs.demandsNoPo} · Cancelled {c.tabs.demandsCancelled}),
                  PO {c.tabs.pos} (Pending {c.tabs.posPending} · Received {c.tabs.posReceived}{c.tabs.posCancelled ? ` · Cancelled ${c.tabs.posCancelled}` : ""}), GRR {c.tabs.grrs}.
                </div>
              </div>
            </div>
          );
        })() : <div className="od-sub">Could not load</div>}
      </div>}

      {popUp()}
    </div>
  );
}

// A document in a Procurement check list: its number (opening it) and its date.
function DocLink({ d }: { d: DocRef }) {
  const href = d.kind === "demand" ? `/procurement/demand/${d.id}` : d.kind === "po" ? `/procurement/po/${d.id}` : `/procurement/grn/${d.id}`;
  const kind = d.kind === "demand" ? "Demand" : d.kind === "po" ? "PO" : "GRR";
  return <><Link href={href}>{kind} {d.no}</Link> <span className="od-dim">· {dmy(d.date)}</span></>;
}

function List({ children }: { children: ReactNode }) { return <div className="od-list">{children}</div>; }
function Row({ left, right }: { left: ReactNode; right: ReactNode }) { return <div><span>{left}</span><b>{right}</b></div>; }
