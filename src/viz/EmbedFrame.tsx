import React, { useEffect, useMemo, useRef, useState } from "react";
import { makeCtx, CtxOverride } from "../state";
import { EMPTY_FILTERS, Filters, Snapshot } from "../lib/types";
import { TooltipProvider } from "../components/Tooltip";
import { FilterBar } from "../components/FilterBar";
import { ProjectPage } from "../views/Views";
import { dateShort } from "../lib/format";
import { VizDef } from "./registry";
import { VizOptions, siteBase } from "./options";
import { VizOptsCtx } from "./context";
import { KvLogo } from "../components/KvLogo";

/** Елементи, натискання на які вимикаються налаштуваннями «натискання на графіки» / «картки проєктів». */
const CLICK_TARGETS = ".hb-row, .hist-col, .tm-cell, .tm-head, .map-h, .card, .kind-list button";
const PROJECT_TARGETS = ".tl-name, .c-name a, .tm-cell, .ch-list a, .hpanel .toplist a";

/**
 * Самостійний компонент для вбудовування: та сама візуалізація, що й на сайті, але з власними
 * фільтрами, без меню сайту. Використовується і в режимі вбудовування, і в попередньому перегляді.
 */
export function EmbedFrame({ def, opts, filters, snapshots, zoom, standalone, exporting }: {
  def: VizDef;
  opts: VizOptions;
  filters: Filters;
  snapshots: Snapshot[];
  zoom?: [number, number, number] | null;
  standalone?: boolean; // справжній режим вбудовування (а не перегляд у вікні налаштувань)
  exporting?: boolean; // знімок PNG: без кнопок, перемикачів і навігації
}) {
  const [f, setF] = useState<Filters>(filters);
  const key = JSON.stringify(filters);
  useEffect(() => setF(filters), [key]);
  const [project, setProject] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // які зрізи показувати
  const latest = snapshots[snapshots.length - 1];
  const find = (d: string | null) => (d ? snapshots.find((s) => s.date === d) || null : null);
  let snaps: Snapshot[] = [latest];
  let warn = "";
  if (opts.mode === "historical") {
    const s = find(opts.date1);
    if (s) snaps = [s];
    else warn = `Зріз ${opts.date1 ? dateShort(opts.date1) : ""} більше недоступний на сайті; показано найновіший (${dateShort(latest.date)}).`;
  } else if (opts.mode === "compare") {
    const a = find(opts.date1), b = find(opts.date2);
    if (a && b && a !== b) snaps = [a, b].sort((x, y) => x.date.localeCompare(y.date));
    else warn = "Для порівняння потрібні два різні доступні зрізи; показано найновіший.";
  }

  const ctxs = useMemo(() => snaps.map((s) =>
    makeCtx(s, snapshots, f, def.section, {
      embed: true,
      setFilters: (patch) => setF((cur) => ({ ...cur, ...patch })),
      resetFilters: () => setF({ ...EMPTY_FILTERS, metric: f.metric }),
      go: (_v, patch) => setF((cur) => ({ ...cur, ...(patch || {}) })),
      openProject: (code) => setProject(code),
      hrefFor: () => "#",
      setDate: () => {},
    })), [snaps.map((s) => s.date).join(), f, snapshots]);

  const cls = [
    "embed-frame", exporting ? "is-export" : "", `pal-${opts.palette}`, `font-${opts.font}`,
    opts.theme === "auto" ? "" : `th-${opts.theme}`,
    opts.legend ? "" : "opt-nolegend", opts.values ? "" : "opt-novalues",
    opts.ix.sort ? "" : "ix-nosort", opts.ix.search ? "" : "ix-nosearch",
  ].filter(Boolean).join(" ");

  const onClickCapture = (e: React.MouseEvent) => {
    const t = e.target as Element;
    const block = (!opts.ix.clicks && t.closest(CLICK_TARGETS)) || (!opts.ix.projects && t.closest(PROJECT_TARGETS));
    if (block) { e.preventDefault(); e.stopPropagation(); }
  };
  const fullscreen = () => {
    const el: any = standalone ? document.documentElement : root.current;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else el?.requestFullscreen?.().catch(() => {});
  };
  const siteUrl = siteBase() + "#" + def.section;
  const title = opts.title || def.title(ctxs[0]);
  let sub = opts.subtitle || (def.sub ? def.sub(ctxs[0]) : "");
  // на статичному зображенні підказки «Натисніть…» не мають сенсу
  if (exporting && !opts.subtitle) sub = sub.replace(/\s*Натисніть[^.]*\.?/g, "").trim();
  const Body = def.Body;
  const s0 = ctxs[0];

  return (
    <VizOptsCtx.Provider value={{ opts, zoom }}>
      <CtxOverride value={s0}>
        <TooltipProvider disabled={!opts.ix.tooltips}>
          <div ref={root} className={cls} onClickCapture={onClickCapture} lang="uk">
            <header className="emb-head">
              <div className="emb-titles">
                {opts.logo && <p className="emb-logo"><KvLogo height={18} /><span>Проєкти Київщини · DREAM</span></p>}
                {opts.showTitle && <h2 className="emb-title">{title}</h2>}
                {opts.showSub && sub && <p className="emb-sub">{sub}</p>}
              </div>
              {opts.ix.fullscreen && !exporting && (
                <button type="button" className="emb-fs" onClick={fullscreen} aria-label="На весь екран" title="На весь екран">
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              )}
            </header>
            {warn && <p className="callout emb-warn" role="status">{warn}</p>}
            {opts.filters && !exporting && <FilterBar dataset={def.id.startsWith("excluded") ? "excluded" : "included"} />}
            {ctxs.length === 1 ? (
              <div className="emb-body"><Body /></div>
            ) : (
              <div className="emb-compare">
                {ctxs.map((c) => (
                  <CtxOverride key={c.snap.date} value={c}>
                    <section className="emb-col">
                      <p className="emb-col-h">Зріз {dateShort(c.snap.date)}</p>
                      <Body />
                    </section>
                  </CtxOverride>
                ))}
              </div>
            )}
            {(opts.source || opts.date) && (
              <footer className="emb-foot">
                {opts.source && <span>Джерело: <a href={s0.snap.sourceUrl} target="_blank" rel="noopener noreferrer">DREAM</a>{def.kind === "map" && <> · межі: HDX COD-AB (OCHA), CC BY-IGO</>}</span>}
                {opts.date && <span>Дані на {ctxs.map((c) => dateShort(c.snap.date)).join(" і ")}{opts.mode === "dynamic" ? " (оновлюються)" : ""}</span>}
                {!exporting && <span><a href={siteUrl} target="_blank" rel="noopener noreferrer">Відкрити на сайті ↗</a></span>}
                <span className="emb-note">Бюджет — заявлена вартість, не виділені кошти.</span>
              </footer>
            )}
            {project && (
              <div className="emb-modal" role="dialog" aria-modal="true" aria-label="Картка проєкту">
                <div className="emb-modal-box">
                  <button type="button" className="btn emb-close" onClick={() => setProject(null)}>Закрити ✕</button>
                  <ProjectPage code={project} />
                </div>
              </div>
            )}
          </div>
        </TooltipProvider>
      </CtxOverride>
    </VizOptsCtx.Provider>
  );
}
