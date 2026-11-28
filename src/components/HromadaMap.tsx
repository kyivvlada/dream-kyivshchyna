import React, { useEffect, useMemo, useRef, useState } from "react";
import { select } from "d3-selection";
import "d3-transition"; // додає .transition() до виділень d3
import { zoom as d3zoom, zoomIdentity, ZoomBehavior } from "d3-zoom";
import { useVizOptions, useVizZoom, mapZoomStore } from "../viz/context";
import { geoMercator, geoPath } from "d3-geo";
import { useWidth } from "./Charts";
import { useTooltip } from "./Tooltip";
import { GEO, Hromada } from "../lib/geo";
import { HStat, MetricDef, metricValue, niceBreaks } from "../lib/hromady";
import { int, short, uah, projectsWord } from "../lib/format";

const SEQ = ["#cde2fb", "#86b6ef", "#3987e5", "#1c5cab", "#0d366b"];
const NEG = ["#f3b4b0", "#e06560", "#a8302c"];
const POS = ["#9ec5f4", "#3987e5", "#184f95"];

export interface Scale {
  color: (v: number | null) => string;
  legend: { label: string; color: string; pattern?: boolean }[];
}

export function buildScale(values: (number | null)[], m: MetricDef): Scale {
  const fmt = (v: number) => (m.unit === "uah" ? short(v, false) : int(v));
  const nodata = { label: "немає даних", color: "url(#nodata)", pattern: true };
  if (m.diverging) {
    const abs = values.filter((v): v is number => v != null && v !== 0).map(Math.abs);
    const br = niceBreaks(abs, 3, m.unit === "count");
    const idx = (a: number) => { let i = 0; while (i < br.length && a >= br[i]) i++; return Math.min(i, 2); };
    return {
      color: (v) => (v == null ? "url(#nodata)" : v === 0 ? "var(--zero)" : v < 0 ? NEG[idx(-v)] : POS[idx(v)]),
      legend: [
        ...NEG.map((c, i) => ({ label: `−${i === 0 ? "до " + fmt(br[0] ?? 0) : "від " + fmt(br[i - 1] ?? 0)}`, color: c })).reverse(),
        { label: "без змін", color: "var(--zero)" },
        ...POS.map((c, i) => ({ label: `+${i === 0 ? "до " + fmt(br[0] ?? 0) : "від " + fmt(br[i - 1] ?? 0)}`, color: c })),
        nodata,
      ],
    };
  }
  const br = niceBreaks(values.filter((v): v is number => v != null), 5, m.unit === "count");
  const colors = SEQ.slice(SEQ.length - (br.length + 1));
  const cls = (v: number) => { let i = 0; while (i < br.length && v >= br[i]) i++; return i; };
  const color = (v: number | null) => (v == null ? "url(#nodata)" : v <= 0 ? "var(--zero)" : colors[cls(v)]);
  // підписи класів — за фактичними значеннями, порожні класи не показуємо
  const present = values.filter((v): v is number => v != null && v > 0);
  const legend: Scale["legend"] = [{ label: "0", color: "var(--zero)" }];
  const lbl = (v: number) => (m.unit === "uah" ? short(v, false) : int(v));
  colors.forEach((c, i) => {
    const inCls = present.filter((v) => cls(v) === i);
    if (!inCls.length) return;
    if (m.unit === "count") {
      const lo = Math.min(...inCls), hi = Math.max(...inCls);
      legend.push({ label: lo === hi ? int(lo) : `${int(lo)}–${int(hi)}`, color: c });
    } else {
      const lo = i === 0 ? null : br[i - 1], hi = br[i] ?? null;
      legend.push({ label: lo == null ? `до ${lbl(hi!)}` : hi == null ? `від ${lbl(lo)}` : `${lbl(lo)}–${lbl(hi)}`, color: c });
    }
  });
  legend.push(nodata);
  return { color, legend };
}

export function HromadaMap({ stats, metric, scale, selected, district, focus, onSelect }: {
  stats: Map<string, HStat>;
  metric: MetricDef;
  scale: Scale;
  selected: string | null;
  district: string | null;
  focus?: string | null; // показати одну громаду (режим вбудовування «Громаду»)
  onSelect: (id: string) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const { show, hide } = useTooltip();
  const vo = useVizOptions();
  const initZoom = useVizZoom();
  const zoomable = vo ? vo.ix.zoom : true;
  const labels = vo ? vo.labels : false;
  const h = Math.round(Math.max(320, Math.min(w * 1.02, 720)));
  const svgRef = useRef<SVGSVGElement>(null);
  const zb = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [t, setT] = useState<{ k: number; x: number; y: number }>(() => initZoom ? { k: initZoom[0], x: initZoom[1], y: initZoom[2] } : { k: 1, x: 0, y: 0 });

  const geo = useMemo(() => {
    if (!w) return null;
    const fh = focus ? GEO.hromadas.find((x) => x.id === focus) : null;
    const fd = !fh && district ? GEO.districts.find((d) => d.id === district) : null;
    const target = fh ? { type: "Feature", geometry: fh.geometry } : fd ? { type: "Feature", geometry: fd.geometry } : { type: "FeatureCollection", features: GEO.hromadas.map((x) => ({ type: "Feature", geometry: x.geometry })) };
    const pad = fh ? Math.min(w, h) * 0.18 : 10;
    const proj = geoMercator().fitExtent([[pad, pad], [w - pad, h - pad]], target as any);
    const path = geoPath(proj);
    return {
      path,
      hrom: GEO.hromadas.map((x) => ({ x, d: path(x.geometry as any) || "", c: path.centroid(x.geometry as any) })),
      dist: GEO.districts.map((d) => ({ d, p: path(d.geometry as any) || "", c: path.centroid(d.geometry as any) })),
      kyiv: GEO.context.filter((c) => c.id.startsWith("UA80")).map((c) => ({ c, p: path(c.geometry as any) || "", ctr: path.centroid(c.geometry as any) })),
    };
  }, [w, h, district, focus]);

  // масштабування: кнопки, перетягування, Ctrl/⌘ + коліщатко, жест двома пальцями
  useEffect(() => {
    if (!svgRef.current || !zoomable) return;
    const svg = select(svgRef.current);
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 8])
      .translateExtent([[0, 0], [w, h]])
      .filter((e: any) => (e.type === "wheel" ? e.ctrlKey || e.metaKey : e.type.startsWith("touch") ? e.touches.length > 1 : !e.button))
      .on("zoom", (e) => {
        const n = { k: e.transform.k, x: e.transform.x, y: e.transform.y };
        setT(n);
        if (!vo) mapZoomStore.z = n.k === 1 ? null : [n.k, n.x, n.y];
      });
    zb.current = z;
    svg.call(z as any).on("dblclick.zoom", null);
    svg.call(z.transform as any, zoomIdentity.translate(t.x, t.y).scale(t.k));
    return () => { svg.on(".zoom", null); };
  }, [w, h, zoomable]);
  useEffect(() => { // зміна району/громади скидає масштаб
    if (zb.current && svgRef.current && (district || focus)) select(svgRef.current).call(zb.current.transform as any, zoomIdentity);
  }, [district, focus]);
  const zoomBy = (f: number) => svgRef.current && zb.current && select(svgRef.current).transition().duration(200).call(zb.current.scaleBy as any, f);
  const reset = () => svgRef.current && zb.current && select(svgRef.current).transition().duration(200).call(zb.current.transform as any, zoomIdentity);

  const tip = (x: Hromada) => {
    const s = stats.get(x.id)!;
    const v = metricValue(s, metric.id);
    return (
      <>
        <strong>{x.name}</strong>
        <dl>
          <dt>Район</dt><dd>{x.district}</dd>
          <dt>Проєктів</dt><dd>{int(s.count)}</dd>
          <dt>Вартість</dt><dd>{uah(s.budget)}</dd>
          {metric.id !== "count" && metric.id !== "budget" && <><dt>{metric.label}</dt><dd>{v == null ? "немає даних" : metric.unit === "uah" ? uah(v) : int(v)}</dd></>}
        </dl>
        {s.multi.length > 0 && <p className="tip-note">Ще {s.multi.length} міжмуніципальн. {projectsWord(s.multi.length)} за участю громади — не додаються до сум.</p>}
        <p className="tip-note">Натисніть, щоб відкрити панель громади</p>
      </>
    );
  };
  const k = t.k;

  return (
    <div ref={ref} className="map-wrap" style={{ height: h }}>
      {geo && (
        <svg ref={svgRef} width={w} height={h} role="group" aria-label={`Карта громад Київської області: ${metric.label}`}
          style={{ touchAction: k > 1 ? "none" : "pan-y", cursor: zoomable && k > 1 ? "grab" : undefined }}>
          <defs>
            <pattern id="nodata" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--nodata-bg)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--nodata-line)" strokeWidth="2" />
            </pattern>
            <pattern id="kyivhatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <rect width="5" height="5" fill="var(--surface)" />
              <line x1="0" y1="0" x2="0" y2="5" stroke="var(--line-strong)" strokeWidth="1" />
            </pattern>
          </defs>
          <g transform={`translate(${t.x},${t.y}) scale(${k})`}>
            {geo.kyiv.map(({ c, p }) => <path key={c.id} d={p} fill="url(#kyivhatch)" stroke="var(--muted)" strokeWidth={0.8 / k} aria-hidden="true" />)}
            {geo.hrom.map(({ x, d }) => {
              const s = stats.get(x.id)!;
              const v = metricValue(s, metric.id);
              const out = (district && x.districtId !== district) || (focus && x.id !== focus);
              return (
                <path key={x.id} d={d} fill={scale.color(v)} className={"map-h" + (out ? " is-out" : "")} style={{ strokeWidth: 0.8 / k }}
                  tabIndex={out ? -1 : 0} role="button"
                  aria-label={`${x.name}, ${x.district}: ${int(s.count)} ${projectsWord(s.count)}, ${short(s.budget)}`}
                  aria-pressed={selected === x.id}
                  onMouseMove={(e) => !out && show(tip(x), e)} onMouseLeave={hide}
                  onFocus={(e) => show(tip(x), (e.currentTarget as Element).getBoundingClientRect())} onBlur={hide}
                  onClick={() => { if (!out) { hide(); onSelect(x.id); } }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(x.id); } }} />
              );
            })}
            {geo.dist.map(({ d, p }) => <path key={d.id} d={p} className="map-d" style={{ strokeWidth: 1.4 / k }} aria-hidden="true" />)}
            {selected && geo.hrom.filter(({ x }) => x.id === selected).map(({ d }) => <path key="sel" d={d} className="map-sel" style={{ strokeWidth: 3.5 / k }} aria-hidden="true" />)}
          </g>
          {/* підписи — поза трансформацією, щоб розмір шрифту не змінювався під час наближення */}
          {labels && geo.hrom.filter(({ x }) => !((district && x.districtId !== district) || (focus && x.id !== focus))).map(({ x, c }) => (
            <text key={"l" + x.id} x={c[0] * k + t.x} y={c[1] * k + t.y} className="map-hl" aria-hidden="true">{x.name.replace(/ громада$/, "")}</text>
          ))}
          {!labels && geo.dist.filter(({ d }) => !district || d.id === district).map(({ d, c }) => (
            <text key={d.id} x={c[0] * k + t.x} y={c[1] * k + t.y} className="map-dl" aria-hidden="true">{d.name.replace(" район", "")}</text>
          ))}
          {geo.kyiv.map(({ c, ctr }) => <text key={"k" + c.id} x={ctr[0] * k + t.x} y={ctr[1] * k + t.y} className="map-city" aria-hidden="true">Київ</text>)}
        </svg>
      )}
      {geo && zoomable && (
        <div className="map-zoom">
          <button type="button" onClick={() => zoomBy(1.6)} aria-label="Наблизити">+</button>
          <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label="Віддалити" disabled={k <= 1.001}>−</button>
          <button type="button" onClick={reset} aria-label="Показати всю карту" disabled={k <= 1.001} title="Скинути масштаб">⟲</button>
        </div>
      )}
    </div>
  );
}

export function Legend({ scale, metric }: { scale: Scale; metric: MetricDef }) {
  return (
    <div className="map-legend" aria-label={`Легенда: ${metric.label}`}>
      <span className="kpi-l">{metric.label}{metric.unit === "uah" ? ", грн" : ""}</span>
      <ul>
        {scale.legend.map((l) => (
          <li key={l.label}>
            <svg width="16" height="12" aria-hidden="true">
              <defs>
                <pattern id={"lg-nodata"} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="4" height="4" fill="var(--nodata-bg)" /><line x1="0" y1="0" x2="0" y2="4" stroke="var(--nodata-line)" strokeWidth="1.5" />
                </pattern>
              </defs>
              <rect width="16" height="12" rx="2" fill={l.pattern ? "url(#lg-nodata)" : l.color} stroke="var(--line-strong)" strokeWidth="0.5" />
            </svg>
            {l.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
