import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../state";
import { vizById } from "./registry";
import { saveCSV, toCSV } from "../lib/csv";
import { slug } from "./png";

/** Меню «⋯» картки: завантажити PNG, вбудувати на сайт. */
function VizMenu({ id, title }: { id: string; title: string }) {
  const c = useApp();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const items = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") || []);
    items()[0]?.focus();
    const onDoc = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && e.target !== btn.current) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); btn.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = items(), i = list.indexOf(document.activeElement as HTMLButtonElement);
        list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const pick = (f?: (id: string) => void) => { setOpen(false); f?.(id); };
  return (
    <div className="viz-menu">
      <button ref={btn} type="button" className="viz-more" aria-haspopup="menu" aria-expanded={open} aria-label={`Дії: ${title}`} title="Завантажити або вбудувати" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1.7" /><circle cx="10" cy="10" r="1.7" /><circle cx="16" cy="10" r="1.7" /></svg>
      </button>
      {open && (
        <div ref={menu} className="viz-menu-list" role="menu" aria-label={`Дії: ${title}`}>
          <button type="button" role="menuitem" onClick={() => pick(c.openPng)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14v2.5h12V14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Завантажити PNG…
          </button>
          <button type="button" role="menuitem" onClick={async () => {
            setOpen(false);
            const rows = id.startsWith("excluded") ? c.excluded : c.included;
            await saveCSV(`${slug(title)}-${c.snap.date}.csv`, toCSV(rows));
          }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h8l4 4v10H4zM12 3v4h4M7 11h6M7 14h6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
            Завантажити дані (CSV)
          </button>
          <button type="button" role="menuitem" onClick={() => pick(c.openEmbed)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5 2 10l5 5M13 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Вбудувати на сайт…
          </button>
        </div>
      )}
    </div>
  );
}

/** Картка візуалізації на сайті: заголовок, меню «⋯» і сам компонент із реєстру. */
export function Viz({ id, bare }: { id: string; bare?: boolean }) {
  const c = useApp();
  const def = vizById(id);
  if (!def) return null;
  const Body = def.Body;
  return (
    <section id={"viz-" + id} className={(bare ? "viz viz-bare" : "panel viz") + (def.wide ? " panel-wide" : "")}>
      <header className="panel-head viz-head">
        <div>
          <h3>{def.title(c)}</h3>
          {def.sub && <p className="panel-sub">{def.sub(c)}</p>}
        </div>
        {!c.embed && (c.openEmbed || c.openPng) && <VizMenu id={id} title={def.title(c)} />}
      </header>
      <Body />
    </section>
  );
}
