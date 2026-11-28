import React, { useEffect, useState } from "react";
import { useApp } from "../state";
import { activeFilterCount, sumBudget } from "../lib/data";
import { int, projectsWord, short, shortInitiator } from "../lib/format";
import { BUDGET_EDGE_LABELS } from "../config/sectors";
import { Filters } from "../lib/types";
import { DISTRICTS } from "../lib/geo";

const GEO_LABELS: Record<string, string> = {
  single: "Громаду визначено",
  multiple: "Кілька громад",
  undetermined: "Громаду не визначено",
};

export function FilterBar({ dataset = "included" }: { dataset?: "included" | "excluded" }) {
  const { filters: f, setFilters, resetFilters, dicts, included, excluded } = useApp();
  const rows = dataset === "included" ? included : excluded;
  const [q, setQ] = useState(f.q);
  const [open, setOpen] = useState(false);
  useEffect(() => setQ(f.q), [f.q]);
  useEffect(() => {
    if (q === f.q) return;
    const t = setTimeout(() => setFilters({ q }), 250);
    return () => clearTimeout(t);
  }, [q]);

  const n = activeFilterCount(f);
  const subs = f.sector ? dicts.subsectorsBySector[f.sector] || [] : dicts.subsector;

  const sel = (id: string, label: string, value: string | null, options: [string, string][], onChange: (v: string | null) => void) => (
    <label className="fld" htmlFor={id}>
      <span>{label}</span>
      <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Усі</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );

  const chips: [string, Partial<Filters>][] = [];
  if (f.q.trim()) chips.push([`Пошук: «${f.q.trim()}»`, { q: "" }]);
  if (f.sector) chips.push([`Галузь: ${f.sector}`, { sector: null, subsector: null }]);
  if (f.subsector) chips.push([`Підсектор: ${f.subsector}`, { subsector: null }]);
  if (f.district) chips.push([`Район: ${DISTRICTS.find((d) => d.id === f.district)?.name ?? ""}`, { district: null }]);
  if (f.community) chips.push([`Громада: ${f.community}`, { community: null }]);
  if (f.initiator) chips.push([`Ініціатор: ${shortInitiator(f.initiator)}`, { initiator: null }]);
  if (f.stage) chips.push([`Стадія: ${f.stage}`, { stage: null }]);
  if (f.geo) chips.push([GEO_LABELS[f.geo], { geo: null }]);
  if (f.bmin != null || f.bmax != null)
    chips.push([`Бюджет: від ${BUDGET_EDGE_LABELS[f.bmin ?? 0]} до ${BUDGET_EDGE_LABELS[f.bmax ?? BUDGET_EDGE_LABELS.length - 1]}`, { bmin: null, bmax: null }]);

  return (
    <section className="filters" aria-label="Фільтри">
      <div className="filters-top">
        <label className="search" htmlFor="f-q">
          <span className="sr">Пошук</span>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M13 13l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /></svg>
          <input id="f-q" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Назва, код DREAM, громада або ініціатор" autoComplete="off" />
        </label>
        <button type="button" className="btn btn-ghost filters-toggle" aria-expanded={open} aria-controls="filters-grid" onClick={() => setOpen(!open)}>
          Фільтри{n ? ` · ${n}` : ""}
        </button>
      </div>
      <div id="filters-grid" className={"filters-grid" + (open ? " is-open" : "")}>
        {sel("f-sector", "Галузь", f.sector, dicts.sector.map((s) => [s, s]), (v) => setFilters({ sector: v, subsector: null }))}
        {sel("f-sub", "Підсектор", f.subsector, subs.map((s) => [s, s]), (v) => setFilters({ subsector: v }))}
        {sel("f-dist", "Район", f.district, DISTRICTS.map((d) => [d.id, d.name]), (v) => setFilters({ district: v }))}
        {sel("f-comm", "Громада", f.community, dicts.community.map((s) => [s, s]), (v) => setFilters({ community: v }))}
        {sel("f-init", "Ініціатор", f.initiator, dicts.initiator.map((s) => [s, shortInitiator(s)]), (v) => setFilters({ initiator: v }))}
        {sel("f-stage", "Стадія підготовки", f.stage, dicts.stage.map((s) => [s, s]), (v) => setFilters({ stage: v }))}
        {sel("f-geo", "Дані про громаду", f.geo, Object.entries(GEO_LABELS), (v) => setFilters({ geo: (v as any) || null }))}
        <div className="fld fld-range">
          <span id="f-b-label">Бюджет, грн</span>
          <div className="range-pair" role="group" aria-labelledby="f-b-label">
            <select id="f-bmin" aria-label="Бюджет від" value={f.bmin ?? ""} onChange={(e) => setFilters({ bmin: e.target.value === "" ? null : +e.target.value })}>
              <option value="">від 0</option>
              {BUDGET_EDGE_LABELS.slice(1, -1).map((l, i) => <option key={i} value={i + 1} disabled={f.bmax != null && i + 1 >= f.bmax}>від {l}</option>)}
            </select>
            <select id="f-bmax" aria-label="Бюджет до" value={f.bmax ?? ""} onChange={(e) => setFilters({ bmax: e.target.value === "" ? null : +e.target.value })}>
              <option value="">без обмеження</option>
              {BUDGET_EDGE_LABELS.slice(1, -1).map((l, i) => <option key={i} value={i + 1} disabled={f.bmin != null && i + 1 <= f.bmin}>до {l}</option>)}
            </select>
          </div>
        </div>
      </div>
      <div className="filters-status" aria-live="polite">
        <p>
          Знайдено <b>{int(rows.length)}</b> {projectsWord(rows.length)}
          {dataset === "excluded" ? " серед виключених" : ""} · <b>{short(sumBudget(rows))}</b>
        </p>
        {chips.length > 0 && (
          <ul className="chips">
            {chips.map(([l, patch]) => (
              <li key={l}><button type="button" onClick={() => setFilters(patch)} aria-label={`Прибрати фільтр ${l}`}>{l}<span aria-hidden="true">×</span></button></li>
            ))}
          </ul>
        )}
        {n > 0 && <button type="button" className="btn btn-reset" onClick={resetFilters}>Скинути фільтри</button>}
      </div>
    </section>
  );
}
