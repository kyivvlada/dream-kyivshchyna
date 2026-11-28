import React, { useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, treemap, treemapSquarify } from "d3-hierarchy";
import { useTooltip } from "./Tooltip";
import { short, uah, int, pct, projectsWord } from "../lib/format";
import { sectorColor, BUDGET_EDGES, BUDGET_BIN_LABELS } from "../config/sectors";
import { Project } from "../lib/types";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref as React.RefObject<T>, w];
}

export function Toggle<T extends string>({ value, options, onChange, label }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export interface BarItem {
  key: string;
  label: string;
  count: number;
  budget: number;
  color?: string;
  muted?: boolean;
  note?: string;
}

/** Горизонтальні смуги в HTML: довгі назви переносяться, кожна смуга — кнопка. */
export function HBars({ items, measure, totalCount, totalBudget, baseLabel, onPick, limit }: {
  items: BarItem[];
  measure: "budget" | "count";
  totalCount: number;
  totalBudget: number;
  baseLabel: string; // «поточної вибірки» тощо
  onPick?: (key: string) => void;
  limit?: number;
}) {
  const { show, hide } = useTooltip();
  const sorted = [...items].sort((a, b) => (measure === "budget" ? b.budget - a.budget : b.count - a.count) || a.label.localeCompare(b.label, "uk"));
  const shown = limit ? sorted.slice(0, limit) : sorted;
  const max = Math.max(1, ...shown.map((i) => (measure === "budget" ? i.budget : i.count)));
  if (!items.length) return <Empty />;
  const tip = (i: BarItem) => (
    <>
      <strong>{i.label}</strong>
      <dl>
        <dt>Бюджет</dt><dd>{uah(i.budget)}</dd>
        <dt>Частка бюджету</dt><dd>{pct(i.budget, totalBudget)} від {short(totalBudget)} {baseLabel}</dd>
        <dt>Проєктів</dt><dd>{int(i.count)} — {pct(i.count, totalCount)} від {int(totalCount)}</dd>
      </dl>
      {i.note && <p className="tip-note">{i.note}</p>}
    </>
  );
  return (
    <ol className="hbars">
      {shown.map((i) => {
        const v = measure === "budget" ? i.budget : i.count;
        const content = (
          <>
            <span className="hb-label">{i.label}</span>
            <span className="hb-track">
              <span className="hb-bar" style={{ width: `${Math.max(0.6, (v / max) * 100)}%`, background: i.muted ? "var(--muted-mark)" : i.color || "var(--accent)" }} />
              <span className="hb-val">{measure === "budget" ? short(v) : int(v)}</span>
            </span>
          </>
        );
        const handlers = {
          onMouseMove: (e: React.MouseEvent) => show(tip(i), e),
          onMouseLeave: hide,
          onFocus: (e: React.FocusEvent) => show(tip(i), (e.currentTarget as Element).getBoundingClientRect()),
          onBlur: hide,
        };
        return (
          <li key={i.key}>
            {onPick && !i.muted ? (
              <button type="button" className="hb-row" onClick={() => { hide(); onPick(i.key); }} {...handlers}>{content}</button>
            ) : (
              <div className="hb-row" tabIndex={0} {...handlers}>{content}</div>
            )}
          </li>
        );
      })}
      {limit && sorted.length > limit && <li className="hb-more">і ще {sorted.length - limit} у повному рейтингу</li>}
    </ol>
  );
}

export function Empty({ text = "За цими фільтрами проєктів не знайдено." }: { text?: string }) {
  return <p className="empty">{text}</p>;
}

/** Treemap: галузь → проєкти. Площа = бюджет. */
export function Treemap({ rows, onSector, onProject }: {
  rows: Project[];
  onSector: (s: string) => void;
  onProject: (code: string) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const { show, hide } = useTooltip();
  const h = w < 560 ? 420 : 480;
  const withBudget = rows.filter((r) => r.budget != null && r.budget > 0);
  const total = withBudget.reduce((a, r) => a + r.budget!, 0);
  const layout = useMemo(() => {
    if (!w || !withBudget.length) return null;
    const bySector = new Map<string, Project[]>();
    withBudget.forEach((r) => {
      const k = r.sector ?? "Не вказано";
      if (!bySector.has(k)) bySector.set(k, []);
      bySector.get(k)!.push(r);
    });
    const root = hierarchy<any>({ children: [...bySector].map(([k, ps]) => ({ name: k, children: ps.map((p) => ({ p })) })) })
      .sum((d: any) => (d.p ? d.p.budget : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    treemap<any>().tile(treemapSquarify.ratio(1.3)).size([w, h]).paddingOuter(2).paddingTop(20).paddingInner(1).round(true)(root);
    return root as any;
  }, [w, h, rows]);
  return (
    <div ref={ref} className="treemap-wrap">
      {!withBudget.length ? <Empty /> : layout && (
        <svg width={w} height={h} role="img" aria-label="Розподіл бюджету за галузями та проєктами">
          {layout.children.map((s: any) => {
            const sw = s.x1 - s.x0, sh = s.y1 - s.y0;
            const name = s.data.name as string;
            const stip = (
              <>
                <strong>{name}</strong>
                <dl>
                  <dt>Бюджет</dt><dd>{uah(s.value)}</dd>
                  <dt>Частка</dt><dd>{pct(s.value, total)} від {short(total)} у вибірці</dd>
                  <dt>Проєктів</dt><dd>{int(s.children.length)}</dd>
                </dl>
                <p className="tip-note">Натисніть, щоб відкрити галузь</p>
              </>
            );
            return (
              <g key={name}>
                <rect x={s.x0} y={s.y0} width={sw} height={sh} fill="var(--surface)" stroke="var(--line)" />
                {s.children.map((c: any) => {
                  const p: Project = c.data.p;
                  const cw = c.x1 - c.x0, ch = c.y1 - c.y0;
                  const ptip = (
                    <>
                      <span className="tip-eyebrow">{name}</span>
                      <strong>{p.name}</strong>
                      <dl>
                        <dt>Бюджет</dt><dd>{uah(p.budget)}</dd>
                        <dt>Частка</dt><dd>{pct(p.budget!, total)} від {short(total)} у вибірці</dd>
                        <dt>Код</dt><dd>{p.code}</dd>
                      </dl>
                    </>
                  );
                  return (
                    <rect key={p.code} x={c.x0} y={c.y0} width={Math.max(0, cw)} height={Math.max(0, ch)}
                      fill={sectorColor(p.sector)} className="tm-cell" tabIndex={-1}
                      onMouseMove={(e) => show(ptip, e)} onMouseLeave={hide}
                      onClick={() => { hide(); onProject(p.code); }} />
                  );
                })}
                <g className="tm-head" tabIndex={0} role="button" aria-label={`${name}: ${short(s.value)}, ${s.children.length} ${projectsWord(s.children.length)}`}
                  onClick={() => { hide(); onSector(name); }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSector(name); } }}
                  onMouseMove={(e) => show(stip, e)} onMouseLeave={hide}
                  onFocus={(e) => show(stip, (e.currentTarget as Element).getBoundingClientRect())} onBlur={hide}>
                  <rect x={s.x0} y={s.y0} width={sw} height={20} fill="transparent" />
                  {sw > 60 && (
                    <text x={s.x0 + 5} y={s.y0 + 14} className="tm-label">
                      {fit(`${name} · ${short(s.value, false)}`, sw - 10)}
                    </text>
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
function fit(s: string, px: number) {
  const max = Math.floor(px / 6.6);
  return s.length > max ? s.slice(0, Math.max(1, max - 1)) + "…" : s;
}

/** Розподіл за бюджетними діапазонами (вертикальні стовпчики). */
export function BudgetHistogram({ rows, onBin }: { rows: Project[]; onBin: (i: number) => void }) {
  const { show, hide } = useTooltip();
  const bins = BUDGET_BIN_LABELS.map((label, i) => ({ label, i, count: 0, budget: 0 }));
  const known = rows.filter((r) => r.budget != null);
  known.forEach((r) => {
    const i = BUDGET_EDGES.findIndex((e, k) => r.budget! >= e && r.budget! < BUDGET_EDGES[k + 1]);
    if (i >= 0) { bins[i].count++; bins[i].budget += r.budget!; }
  });
  const max = Math.max(1, ...bins.map((b) => b.count));
  const totalB = known.reduce((a, r) => a + r.budget!, 0);
  if (!rows.length) return <Empty />;
  return (
    <div className="hist">
      {bins.map((b) => {
        const tip = (
          <>
            <strong>Бюджет {b.label} грн</strong>
            <dl>
              <dt>Проєктів</dt><dd>{int(b.count)} — {pct(b.count, known.length)} від {int(known.length)} з відомим бюджетом</dd>
              <dt>Сума</dt><dd>{uah(b.budget)}</dd>
              <dt>Частка суми</dt><dd>{pct(b.budget, totalB)} від {short(totalB)}</dd>
            </dl>
          </>
        );
        return (
          <button type="button" key={b.i} className="hist-col" disabled={!b.count}
            onClick={() => { hide(); onBin(b.i); }}
            onMouseMove={(e) => show(tip, e)} onMouseLeave={hide}
            onFocus={(e) => show(tip, e.currentTarget.getBoundingClientRect())} onBlur={hide}>
            <span className="hist-n">{b.count}</span>
            <span className="hist-bar-area"><span className="hist-bar" style={{ height: `${(b.count / max) * 100}%` }} /></span>
            <span className="hist-label">{b.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Одна смуга-частка (для стадій, статусу громади). Кожен сегмент підписано. */
export function ShareStrip({ parts, total, unit }: { parts: { label: string; value: number; color: string; budget?: number }[]; total: number; unit: "count" }) {
  const { show, hide } = useTooltip();
  if (!total) return <Empty />;
  return (
    <div className="strip-wrap">
      <div className="strip" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join("; ")}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <span key={p.label} style={{ flexGrow: p.value, background: p.color }}
            onMouseMove={(e) => show(<><strong>{p.label}</strong><dl><dt>Проєктів</dt><dd>{int(p.value)} — {pct(p.value, total)} від {int(total)}</dd>{p.budget != null && <><dt>Бюджет</dt><dd>{uah(p.budget)}</dd></>}</dl></>, e)}
            onMouseLeave={hide} />
        ))}
      </div>
      <ul className="strip-legend">
        {parts.map((p) => (
          <li key={p.label}><i style={{ background: p.color }} />{p.label}: <b>{int(p.value)}</b> ({pct(p.value, total)}){p.budget != null && <> · {short(p.budget)}</>}</li>
        ))}
      </ul>
    </div>
  );
}
