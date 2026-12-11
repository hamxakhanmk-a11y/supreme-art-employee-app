"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { MODULE_HOME, getSubNav, pathToModule, visibleSubNav, type ModuleDef } from "@/components/nav-config";

// The phone menu: a ☰ button in the top bar that slides in a panel listing every section the person can open,
// with the pages of each under it, the way phone apps do it - instead of a sideways strip of section tabs where
// most of them sit off the screen. The open section is expanded; tapping another section's name shows its pages.
// Only shown on narrow screens (see .topnav-menu-btn in globals.css).
export default function MobileNav({
  modules, me,
}: {
  modules: ModuleDef[];
  me: { role: string; modules: string[]; name: string; email: string } | null;
}) {
  const pathname = usePathname();
  const activeModule = pathToModule(pathname);
  // The page the menu was opened on: once the page changes (a link tapped, Back pressed) the menu counts as closed.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  const [expanded, setExpanded] = useState<string>(activeModule);
  // No page scrolling behind the open panel; Escape closes it.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenOn(null); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="topnav-menu-btn"
        aria-label="Open menu"
        aria-expanded={open}
        onClick={() => { setExpanded(activeModule); setOpen(true); }}
      >
        <span /><span /><span />
      </button>
      {open && (
        <div className="mnav-root" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="mnav-backdrop" onClick={() => setOpen(false)} />
          <nav className="mnav-panel">
            <div className="mnav-head">
              <Image src="/logo.png" alt="" width={26} height={26} style={{ width: 26, height: 26, objectFit: "contain" }} />
              <span style={{ fontWeight: 700, fontSize: 15 }}>Supreme Art <span style={{ color: "var(--brand)" }}>ERP</span></span>
              <button type="button" className="mnav-close" aria-label="Close menu" onClick={() => setOpen(false)}>✕</button>
            </div>
            <div className="mnav-list">
              {modules.map(m => {
                const home = MODULE_HOME[m.key] || "/";
                const subs = visibleSubNav(getSubNav(home, m.key), m.key, me);
                const isOpen = expanded === m.key;
                const isActive = activeModule === m.key;
                return (
                  <div key={m.key} className={`mnav-group ${isActive ? "active" : ""}`}>
                    {subs.length > 0 ? (
                      <button type="button" className="mnav-mod" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? "" : m.key)}>
                        <span>{m.label}</span>
                        <span className="mnav-chev" aria-hidden="true">{isOpen ? "▾" : "▸"}</span>
                      </button>
                    ) : (
                      <Link href={home} className="mnav-mod">{m.label}</Link>
                    )}
                    {isOpen && subs.length > 0 && (
                      <div className="mnav-subs">
                        {subs.map(s => {
                          const on = pathname === s.href || (s.href !== "/" && pathname.startsWith(s.href + "/") && !subs.some(o => o.href.length > s.href.length && pathname.startsWith(o.href)));
                          return (
                            <Link key={s.href} href={s.href} className={`mnav-sub ${s.variant === "report" ? "mnav-sub--report" : ""} ${on ? "active" : ""}`}>
                              {s.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {me && (
              <div className="mnav-foot">
                <div style={{ fontWeight: 700 }}>{me.name}</div>
                <div style={{ fontSize: 12, color: "var(--text2)", overflow: "hidden", textOverflow: "ellipsis" }}>{me.email}</div>
              </div>
            )}
          </nav>
        </div>
      )}
    </>
  );
}
