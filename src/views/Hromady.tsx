import React, { useMemo, useState } from "react";
import { useApp } from "../state";
import { applyFilters, groupBy, projectHash, sumBudget } from "../lib/data";
import { GEO, HROMADA_BY_ID, Hromada, hromadaLabel, KIND_LABEL, linkProject, LinkKind, DISTRICTS } from "../lib/geo";
import { districtBreakdown, HStat, hromadaStats, METRICS, MetricDef, metricAvailability, metricValue, offMap } from "../lib/hromady";
import { HromadaMap, Legend, buildScale } from "../components/HromadaMap";
import { FilterBar } from "../components/FilterBar";
import { HBars, Empty, useWidth } from "../components/Charts";
import { ProjectTable } from "../components/ProjectTable";
import { Stat, TopList, StagePanel, DISCLAIMER } from "./Views";
import { Viz } from "../viz/Viz";
import { useVizOptions } from "../viz/context";
import { useTooltip } from "../components/Tooltip";
import { dateShort, dateUk, int, pct, plural, projectsWord, short, uah } from "../lib/format";
import { sectorColor, UNDETERMINED_LABEL, MULTIPLE_PREFIX } from "../config/sectors";
import { saveCSV, tableCSV } from "../lib/csv";
import { Project, Snapshot } from "../lib/types";

let labelIndex: Map<string, string> | null = null;
/** Підпис громади → код КАТОТТГ (будується після завантаження геоданих). */
const labelToId = (label: string) => (labelIndex ||= new Map(GEO.hromadas.map((h) => [hromadaLabel(h), h.id]))).get(label) ?? null;
const fmtM = (m: MetricDef, v: number | null) => (v == null ? "немає даних" : m.unit === "uah" ? uah(v) : int(v));

/** Спільні обчислення для карти, рейтингу й графіків громад (з активними фільтрами контексту). */
export function useHromadyModel() {
  const { snap, snapshots, filters: f } = useApp();
  const metric = METRICS.find((m) => m.id === f.metric) || METRICS[1];
  // попередній зріз для порівняння: обраний у фільтрі або найближчий раніший
  const earlier = snapshots.filter((s) => s.date < snap.date);
  const prev: Snapshot | null = earlier.find((s) => s.date === f.cmp) || earlier[earlier.length - 1] || null;
  // карта завжди показує всю область: фільтри громади й району тут не звужують дані, а виділяють
  const mapFilters = { ...f, community: null, district: null };
  const rows = useMemo(() => applyFilters(snap.included, mapFilters), [snap, f]);
  const prevRows = useMemo(() => (prev ? applyFilters(prev.included, mapFilters) : null), [prev, f]);
  const stats = useMemo(() => hromadaStats(rows, prevRows), [rows, prevRows]);
  const avail = metricAvailability(metric, snap, prev);
  const values = GEO.hromadas.filter((h) => !f.district || h.districtId === f.district).map((h) => (avail ? null : metricValue(stats.get(h.id)!, metric.id)));
  const scale = buildScale(values, metric);
  const selected = f.community ? labelToId(f.community) : null;
  const inDistrict = (h: Hromada) => !f.district || h.districtId === f.district;
  const scopeRows = rows.filter((p) => !f.district || linkProject(p).districtIds.includes(f.district));
  const groups = offMap(scopeRows);
  const linkedBudget = sumBudget(groups.hromada);
  const distName = f.district ? DISTRICTS.find((d) => d.id === f.district)?.name ?? null : null;
  return { metric, earlier, prev, rows, stats, avail, scale, selected, inDistrict, scopeRows, groups, linkedBudget, distName };
}

export function Hromady() {
  const { snap, filters: f, included: filteredRows } = useApp();
  const m = useHromadyModel();
  return (
    <>
      <header className="detail-head">
        <span className="eyebrow">Аналітика за громадами</span>
        <h2>{m.distName ? `${m.distName}: громади на карті` : "69 громад Київщини на карті"}</h2>
        <p className="lede">
          Проєкти включеного портфеля, прив’язані до громад області станом на {dateUk(snap.date)}. Карта не звужується фільтрами громади й району, а виділяє обране;
          решта фільтрів змінюють і карту, і таблиці.
        </p>
      </header>
      <FilterBar />
      <Viz id="hromadyMap" bare />
      {m.selected && <HromadaDetails h={HROMADA_BY_ID.get(m.selected)!} stat={m.stats.get(m.selected)!} />}
      {!m.selected && f.community && (
        <>
          <h3 className="section-h">Проєкти: {f.community}</h3>
          <ProjectTable rows={filteredRows} csvName="DREAM_Kyivshchyna_katehoriia.csv" />
        </>
      )}
      <Viz id="hromadyRanking" />
      <div className="grid">
        <Viz id="hromadyTopBudget" />
        <Viz id="hromadyTopCount" />
        <Viz id="hromadyTopNeed" />
        <Viz id="hromadyDistricts" />
      </div>
      <Viz id="hromadyOffMap" />
      <p className="foot-note">{DISCLAIMER}</p>
    </>
  );
}

export function HromadyMapBody() {
  const { snap, filters: f, setFilters, included: filteredRows, portfolioTotal } = useApp();
  const { metric, earlier, prev, stats, avail, scale, selected, inDistrict, scopeRows, groups, linkedBudget } = useHromadyModel();
  const vo = useVizOptions();
  return (
    <>
      <div className="metric-bar" role="group" aria-label="Показник карти">
        {METRICS.map((m) => {
          const why = metricAvailability(m, snap, prev);
          return (
            <button key={m.id} type="button" aria-pressed={metric.id === m.id} className={why ? "is-na" : ""} title={why || undefined}
              onClick={() => setFilters({ metric: m.id === "budget" ? null : m.id })}>
              {m.label}{why && <span className="na-tag">немає даних</span>}
            </button>
          );
        })}
        {earlier.length > 0 && (
          <label className="fld cmp-fld" htmlFor="f-cmp">
            <span>Порівняти з</span>
            <select id="f-cmp" value={prev?.date ?? ""} onChange={(e) => setFilters({ cmp: e.target.value || null })}>
              {earlier.map((s) => <option key={s.date} value={s.date}>{dateShort(s.date)}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="hromady-grid">
        <section className="panel map-panel">
          <HromadaMap stats={stats} metric={metric} scale={scale} selected={selected}
            district={vo?.mapScope === "oblast" ? null : f.district}
            focus={vo?.mapScope === "hromada" ? selected : null}
            onSelect={(id) => setFilters({ community: selected === id ? null : hromadaLabel(HROMADA_BY_ID.get(id)!) })} />
          {(!vo || vo.legend) && <Legend scale={scale} metric={metric} />}
          {avail && <p className="callout map-na">{avail} Громади показано сірою штриховкою: це відсутність даних, а не нуль.</p>}
          <p className="map-note">
            Межі: {GEO.source.boundaries}, ліцензія {GEO.source.license}; коміт репозиторію {GEO.source.repoCommit}, спрощено для карти. Київ заштриховано: місто не входить до громад області.
          </p>
        </section>
        <aside className="side">
          {selected ? (
            <HromadaPanel h={HROMADA_BY_ID.get(selected)!} stat={stats.get(selected)!} metric={metric} prev={prev} onClose={() => setFilters({ community: null })} />
          ) : f.community ? (
            <CategoryPanel label={f.community} rows={filteredRows} portfolioTotal={portfolioTotal} onClose={() => setFilters({ community: null })} />
          ) : (
            <Summary groups={groups} linkedBudget={linkedBudget} stats={stats} inDistrict={inDistrict} total={sumBudget(scopeRows)} />
          )}
        </aside>
      </div>
    </>
  );
}

export function HromadyRankingBody() {
  const m = useHromadyModel();
  return <Ranking stats={m.stats} inDistrict={m.inDistrict} prev={m.prev} />;
}
export function HromadyTopBudgetBody() {
  const { setFilters } = useApp();
  const m = useHromadyModel();
  return <HBars items={topItems(m.stats, m.inDistrict, "budget")} measure="budget" totalCount={m.groups.hromada.length} totalBudget={m.linkedBudget} baseLabel="прив’язаних до громад" limit={10} onPick={(k) => setFilters({ community: k })} />;
}
export function HromadyTopCountBody() {
  const { setFilters } = useApp();
  const m = useHromadyModel();
  return <HBars items={topItems(m.stats, m.inDistrict, "count")} measure="count" totalCount={m.groups.hromada.length} totalBudget={m.linkedBudget} baseLabel="прив’язаних до громад" limit={10} onPick={(k) => setFilters({ community: k })} />;
}
export function HromadyTopNeedBody() {
  const { snap, setFilters } = useApp();
  const m = useHromadyModel();
  const why = metricAvailability(METRICS[3], snap, m.prev);
  if (why) return <Empty text={why} />;
  return <HBars items={GEO.hromadas.filter(m.inDistrict).map((h) => ({ key: hromadaLabel(h), label: hromadaLabel(h), count: m.stats.get(h.id)!.count, budget: m.stats.get(h.id)!.need ?? 0 })).filter((i) => i.budget > 0)}
    measure="budget" totalCount={m.groups.hromada.length} totalBudget={GEO.hromadas.reduce((a, h) => a + (m.stats.get(h.id)!.need ?? 0), 0)} baseLabel="потреби" limit={10} onPick={(k) => setFilters({ community: k })} />;
}
export function HromadyDistrictsBody() {
  const { setFilters } = useApp();
  const m = useHromadyModel();
  return <HBars items={districtBreakdown(m.scopeRows).map((d) => ({ key: d.key, label: d.label, count: d.count, budget: d.budget, muted: d.special, color: "var(--accent)" }))}
    measure="budget" totalCount={m.scopeRows.length} totalBudget={sumBudget(m.scopeRows)} baseLabel="у вибірці"
    onPick={(k) => DISTRICTS.some((d) => d.id === k) && setFilters({ district: k, community: null })} />;
}
export function HromadyOffMapBody() {
  const m = useHromadyModel();
  return <OffMap groups={m.groups} />;
}

function topItems(stats: Map<string, HStat>, inDistrict: (h: Hromada) => boolean, m: "budget" | "count") {
  return GEO.hromadas.filter(inDistrict).map((h) => {
    const s = stats.get(h.id)!;
    return { key: hromadaLabel(h), label: hromadaLabel(h), count: s.count, budget: s.budget, color: "var(--accent)" };
  }).filter((i) => (m === "budget" ? i.budget : i.count) > 0);
}

function Summary({ groups, linkedBudget, stats, inDistrict, total }: { groups: Record<LinkKind, Project[]>; linkedBudget: number; stats: Map<string, HStat>; inDistrict: (h: Hromada) => boolean; total: number }) {
  const hs = GEO.hromadas.filter(inDistrict);
  const withP = hs.filter((h) => stats.get(h.id)!.count > 0).length;
  const order: LinkKind[] = ["hromada", "multi", "district", "oblast", "kyiv", "unlinked"];
  return (
    <section className="panel">
      <h3 className="side-h">Як проєкти лягли на карту</h3>
      <div className="kpis kpis-side">
        <Stat l="Громад із проєктами" v={`${withP} з ${hs.length}`} />
        <Stat l="Вартість у громадах" v={short(linkedBudget)} s={`${pct(linkedBudget, total)} вибірки`} />
      </div>
      <ul className="kind-list">
        {order.map((k) => (
          <li key={k} className={groups[k].length ? "" : "muted"}>
            <span>{KIND_LABEL[k]}</span>
            <b>{int(groups[k].length)}</b>
            <span className="muted">{short(sumBudget(groups[k]))}</span>
          </li>
        ))}
      </ul>
      <p className="panel-sub">На карті зафарбовано лише проєкти однієї громади. Решту показано під картою окремими переліками, щоб вартість не рахувалася двічі.</p>
      <p className="panel-sub no-png">Натисніть на громаду, щоб відкрити її панель.</p>
    </section>
  );
}

function HromadaPanel({ h, stat, metric, prev, onClose }: { h: Hromada; stat: HStat; metric: MetricDef; prev: Snapshot | null; onClose: () => void }) {
  const { portfolioTotal } = useApp();
  const inferred = stat.rows.filter((p) => linkProject(p).inferred || /населений|у назві/.test(linkProject(p).method));
  return (
    <section className="panel hpanel" aria-label={`Панель громади ${h.name}`}>
      <div className="hpanel-head">
        <div>
          <span className="eyebrow">{h.district}</span>
          <h3>{h.name}</h3>
          <p className="panel-sub">{[h.type, h.center && `центр — ${h.center}`, h.population && `населення ${int(h.population)} (за джерелом меж)`, h.square && `${String(h.square).replace(".", ",")} км²`].filter(Boolean).join(" · ")}</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Закрити панель громади">✕</button>
      </div>
      <div className="kpis kpis-side">
        <Stat l="Вартість проєктів" v={short(stat.budget)} s={<span className="mono">{uah(stat.budget)}</span>} />
        <Stat l="Проєктів" v={int(stat.count)} s={`${new Set(stat.rows.map((p) => p.sector)).size} ${plural(new Set(stat.rows.map((p) => p.sector)).size, "галузь", "галузі", "галузей")}`} />
        <Stat l="Частка в портфелі" v={pct(stat.budget, portfolioTotal)} s={`від ${short(portfolioTotal)} усіх включених`} />
        <Stat l="Забезпечене фінансування" v={stat.funded == null ? "—" : short(stat.funded)} s={stat.funded == null ? "немає в джерелі" : undefined} />
        <Stat l="Потреба у фінансуванні" v={stat.need == null ? "—" : short(stat.need)} s={stat.need == null ? "немає в джерелі" : undefined} />
        <Stat l={prev ? `Зміна з ${dateShort(prev.date)}` : "Зміна вартості"} v={stat.delta == null ? "—" : (stat.delta > 0 ? "+" : stat.delta < 0 ? "−" : "") + short(Math.abs(stat.delta))} s={stat.delta == null ? "потрібен другий зріз" : undefined} />
      </div>
      {stat.multi.length > 0 && (
        <p className="panel-sub">Ще {stat.multi.length} {plural(stat.multi.length, "міжмуніципальний проєкт", "міжмуніципальні проєкти", "міжмуніципальних проєктів")} за участю громади ({short(sumBudget(stat.multi))}) — у суми громади не входять.</p>
      )}
      {inferred.length > 0 && (
        <p className="panel-sub warn">{inferred.length} {projectsWord(inferred.length)} прив’язано сайтом за населеним пунктом або районом — див. перелік нижче.</p>
      )}
      {!stat.count ? <Empty text="У включеному портфелі на цю дату немає проєктів, прив’язаних лише до цієї громади (з урахуванням фільтрів)." /> : (
        <>
          <h4 className="ch-h">Галузі</h4>
          <HBars items={groupBy(stat.rows, (p) => p.sector).map((g) => ({ key: g.key, label: g.key, count: g.count, budget: g.budget, color: sectorColor(g.key) }))}
            measure="budget" totalCount={stat.count} totalBudget={stat.budget} baseLabel="громади" />
          <h4 className="ch-h">Стадії підготовки</h4>
          <p className="panel-sub">Статусу виконання у файлі DREAM немає; показано стадію підготовки документації.</p>
          <StagePanel rows={stat.rows} />
          <h4 className="ch-h">{stat.count < 10 ? `Усі ${stat.count} ${projectsWord(stat.count)}` : "Топ-10 найдорожчих"}</h4>
          <TopList rows={stat.rows} />
        </>
      )}
      <History h={h} />
      <p className="panel-sub no-png">Повний перелік і посилання на картки DREAM — у таблиці під картою.</p>
    </section>
  );
}

/** Динаміка вартості громади за всіма зрізами + історія змін. */
function History({ h }: { h: Hromada }) {
  const { snapshots, filters: f } = useApp();
  const series = snapshots.map((s) => {
    const rs = applyFilters(s.included, { ...f, community: null, district: null }).filter((p) => { const l = linkProject(p); return l.kind === "hromada" && l.ids[0] === h.id; });
    return { date: s.date, budget: sumBudget(rs), count: rs.length, codes: new Map(rs.map((p) => [p.code, p])) };
  });
  const events: { date: string; text: string; code: string }[] = [];
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1], b = series[i];
    b.codes.forEach((p, c) => {
      const q = a.codes.get(c);
      if (!q) events.push({ date: b.date, code: c, text: `з’явився: ${p.name}` });
      else if (q.budget !== p.budget) events.push({ date: b.date, code: c, text: `бюджет ${short(q.budget)} → ${short(p.budget)}: ${p.name}` });
    });
    a.codes.forEach((p, c) => { if (!b.codes.has(c)) events.push({ date: b.date, code: c, text: `вибув: ${p.name}` }); });
  }
  return (
    <>
      <h4 className="ch-h">Динаміка вартості</h4>
      {series.length < 2 ? (
        <p className="panel-sub">Зріз один ({dateShort(series[0].date)}: {short(series[0].budget)}), тому динаміки ще немає. Графік і історія змін з’являться автоматично після імпорту наступного зрізу.</p>
      ) : (
        <>
          <Line series={series} />
          <h4 className="ch-h">Історія змін</h4>
          {!events.length ? <p className="panel-sub">Між зрізами в проєктах громади змін складу й бюджетів немає.</p> : (
            <ul className="ch-list">{events.map((e, i) => <li key={i}><span className="mono">{dateShort(e.date)}</span> · <a href={projectHash(e.code)}>{e.text}</a></li>)}</ul>
          )}
        </>
      )}
    </>
  );
}

function Line({ series }: { series: { date: string; budget: number }[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const { show, hide } = useTooltip();
  const H = 150, P = { l: 8, r: 8, t: 16, b: 22 };
  const max = Math.max(1, ...series.map((s) => s.budget));
  const x = (i: number) => P.l + (i * (w - P.l - P.r)) / Math.max(1, series.length - 1);
  const y = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  return (
    <div ref={ref} className="line-wrap">
      {w > 0 && (
        <svg width={w} height={H} role="img" aria-label={"Вартість проєктів громади: " + series.map((s) => `${dateShort(s.date)} ${short(s.budget)}`).join("; ")}>
          <line x1={P.l} x2={w - P.r} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
          <path d={series.map((s, i) => `${i ? "L" : "M"}${x(i)},${y(s.budget)}`).join("")} fill="none" stroke="var(--accent)" strokeWidth={2} />
          {series.map((s, i) => (
            <g key={s.date}>
              <circle cx={x(i)} cy={y(s.budget)} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2}
                onMouseMove={(e) => show(<><strong>{dateShort(s.date)}</strong><dl><dt>Вартість</dt><dd>{uah(s.budget)}</dd></dl></>, e)} onMouseLeave={hide} />
              <text x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"} className="axis-t">{dateShort(s.date)}</text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

function HromadaDetails({ h, stat }: { h: Hromada; stat: HStat }) {
  const { openProject } = useApp();
  return (
    <>
      <h3 className="section-h">Усі проєкти: {h.name} ({h.district})</h3>
      <ProjectTable rows={stat.rows} csvName={`DREAM_${h.name.replace(/\s+/g, "_")}.csv`} />
      {stat.rows.some((p) => linkProject(p).method !== "назва громади у файлі") && (
        <section className="panel">
          <h4 className="ch-h">Як прив’язано проєкти, де громаду у файлі вказано неповно</h4>
          <ul className="ch-list">
            {stat.rows.filter((p) => linkProject(p).method !== "назва громади у файлі").map((p) => (
              <li key={p.code}><a href={projectHash(p.code)} onClick={(e) => { e.preventDefault(); openProject(p.code); }}>{p.name}</a> <span className="muted">— {linkProject(p).method}</span></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

type SortKey = "name" | "district" | "count" | "budget" | "share" | "top" | "funded" | "need" | "delta";
const topSector = (s: HStat) => groupBy(s.rows, (p) => p.sector).sort((a, b) => b.budget - a.budget)[0]?.key ?? null;
function Ranking({ stats, inDistrict, prev }: { stats: Map<string, HStat>; inDistrict: (h: Hromada) => boolean; prev: Snapshot | null }) {
  const { setFilters } = useApp();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "budget", dir: -1 });
  const [msg, setMsg] = useState("");
  const list = GEO.hromadas.filter(inDistrict).map((h) => stats.get(h.id)!).filter((s) => !q.trim() || (s.h.name + " " + s.h.district + " " + (s.h.center || "")).toLowerCase().includes(q.trim().toLowerCase()));
  const val = (s: HStat, k: SortKey): string | number | null =>
    k === "name" ? s.h.name : k === "district" ? s.h.district : k === "count" ? s.count : k === "budget" || k === "share" ? s.budget : k === "top" ? topSector(s) : k === "funded" ? s.funded : k === "need" ? s.need : s.delta;
  const linked = list.reduce((a, s) => a + s.budget, 0);
  const sorted = [...list].sort((a, b) => {
    const va = val(a, sort.k), vb = val(b, sort.k);
    if (va == null && vb == null) return a.h.name.localeCompare(b.h.name, "uk");
    if (va == null) return 1;
    if (vb == null) return -1;
    const c = typeof va === "number" ? va - (vb as number) : String(va).localeCompare(String(vb), "uk");
    return c * sort.dir || a.h.name.localeCompare(b.h.name, "uk");
  });
  const cols: [SortKey, string, boolean][] = [["name", "Громада", false], ["district", "Район", false], ["count", "Проєктів", true], ["budget", "Загальна вартість, грн", true], ["share", "Частка", true], ["top", "Найбільша галузь", false], ["funded", "Забезпечене фінансування, грн", true], ["need", "Потреба у фінансуванні, грн", true], ["delta", prev ? `Зміна вартості з ${dateShort(prev.date)}, грн` : "Зміна з попереднім зрізом", true]];
  const click = (k: SortKey, num: boolean) => setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: num ? -1 : 1 }));
  const csv = () => tableCSV(cols.map((c) => (c[0] === "share" ? "Частка, %" : c[1])), sorted.map((s) => [s.h.name, s.h.district, s.count, s.budget, linked ? +((s.budget / linked) * 100).toFixed(2) : null, topSector(s), s.funded, s.need, s.delta]));
  return (
    <>
      <div className="rank-head"><p className="panel-sub">{int(list.length)} з {GEO.hromadas.filter(inDistrict).length} громад. Частка — від {short(linked)} проєктів, прив’язаних до однієї громади. Порожні клітинки фінансування й змін означають, що даних немає, а не нуль.</p>
        <div className="rank-tools">
          <label className="search search-sm" htmlFor="r-q"><span className="sr">Пошук громади</span>
            <input id="r-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук громади або району" autoComplete="off" />
          </label>
          <button type="button" className="btn" onClick={async () => setMsg(await saveCSV("DREAM_Kyivshchyna_reityng_hromad.csv", csv()))}>Завантажити CSV</button>
          {msg && <span className="muted" role="status">{msg}</span>}
        </div>
      </div>
      {!sorted.length ? <Empty text="Громад за цим пошуком не знайдено." /> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Рейтинг громад">
          <table className="ptable rank">
            <thead><tr><th scope="col">#</th>
              {cols.map(([k, l, num]) => (
                <th key={k} scope="col" className={num ? "num" : undefined} aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                  <button type="button" onClick={() => click(k, num)}>{l}<span className="sort-ind" aria-hidden="true">{sort.k === k ? (sort.dir === 1 ? "↑" : "↓") : "↕"}</span></button>
                </th>
              ))}
            </tr></thead>
            <tbody>
              {sorted.map((s, i) => (
                <tr key={s.h.id}>
                  <td className="mono">{i + 1}</td>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); setFilters({ community: hromadaLabel(s.h) }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{s.h.name}</a></td>
                  <td>{s.h.district.replace(" район", "")}</td>
                  <td className="num">{int(s.count)}</td>
                  <td className="num">{uah(s.budget)}</td>
                  <td className="num">{s.count ? pct(s.budget, linked) : "—"}</td>
                  <td>{topSector(s) ? <><span className="sw" style={{ background: sectorColor(topSector(s)) }} />{topSector(s)}</> : <span className="muted">—</span>}</td>
                  <td className="num muted">{s.funded == null ? "—" : uah(s.funded)}</td>
                  <td className="num muted">{s.need == null ? "—" : uah(s.need)}</td>
                  <td className="num">{s.delta == null ? <span className="muted">—</span> : (s.delta > 0 ? "+" : s.delta < 0 ? "−" : "") + uah(Math.abs(s.delta))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function OffMap({ groups }: { groups: Record<LinkKind, Project[]> }) {
  const { openProject } = useApp();
  const inferred = groups.hromada.filter((p) => linkProject(p).inferred);
  const sections: { title: string; rows: Project[]; note: string }[] = [
    { title: KIND_LABEL.multi, rows: groups.multi, note: "Проєкт охоплює кілька громад. Його вартість не ділиться між ними і не додається до жодної на карті." },
    { title: KIND_LABEL.district, rows: groups.district, note: "У файлі вказано район(и), але не громаду." },
    { title: KIND_LABEL.oblast, rows: groups.oblast, note: "Територія у файлі — Київська область, без громади. Місце реєстрації ініціатора для прив’язки не використовується." },
    { title: KIND_LABEL.kyiv, rows: groups.kyiv, note: "Територія у файлі — м. Київ: місто не входить до громад області." },
    { title: KIND_LABEL.unlinked, rows: groups.unlinked, note: "Громаду з даних запису однозначно визначити не вдалося." },
    { title: "Прив’язано сайтом за населеним пунктом", rows: inferred, note: "У файлі громаду не вказано, але населений пункт у колонці «Територія» за КАТОТТГ належить лише одній громаді. Ці проєкти є на карті; перевірте прив’язку." },
  ];
  return (
    <div className="offmap">
        {sections.map((s) => (
          <details key={s.title} className="ch-details" open={s.title === KIND_LABEL.unlinked && s.rows.length > 0}>
            <summary>{s.title}: {int(s.rows.length)} · {short(sumBudget(s.rows))}</summary>
            <p className="panel-sub">{s.note}</p>
            {!s.rows.length ? <p className="muted ch-none">Таких проєктів немає.</p> : (
              <ul className="ch-list">
                {[...s.rows].sort((a, b) => (b.budget ?? 0) - (a.budget ?? 0)).map((p) => (
                  <li key={p.code}><a href={projectHash(p.code)} onClick={(e) => { e.preventDefault(); openProject(p.code); }}>{p.name}</a>
                    <span className="muted"> · {uah(p.budget)} · {linkProject(p).kind === "multi" ? linkProject(p).ids.map((id) => hromadaLabel(HROMADA_BY_ID.get(id)!)).join(", ") : linkProject(p).reason || linkProject(p).method}</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        ))}
    </div>
  );
}

/** Панель категорії, що не є громадою на карті: «Громаду не визначено», «Кілька громад (N)». */
function CategoryPanel({ label, rows, portfolioTotal, onClose }: { label: string; rows: Project[]; portfolioTotal: number; onClose: () => void }) {
  const b = sumBudget(rows);
  const isUnd = label === UNDETERMINED_LABEL;
  const isMul = label.startsWith(MULTIPLE_PREFIX);
  return (
    <section className="panel hpanel" aria-label={`Панель: ${label}`}>
      <div className="hpanel-head">
        <div>
          <span className="eyebrow">{isUnd || isMul ? "Окрема категорія, поза картою" : "Громада"}</span>
          <h3>{label}</h3>
          {isUnd && <p className="panel-sub">Записи, для яких у файлі громаду не визначено. Сюди входять обласні проєкти, проєкти в м. Києві та ті, де відомий лише район; розбивку дивіться в переліках під картою.</p>}
          {isMul && rows[0] && <p className="panel-sub">Проєкт охоплює громади: {rows[0].communities.join(", ")}. Вартість не ділиться між ними.</p>}
          {!isUnd && !isMul && <p className="panel-sub">Цієї назви немає серед меж громад області, тому на карті її не виділено.</p>}
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Закрити панель">✕</button>
      </div>
      <div className="kpis kpis-side">
        <Stat l="Вартість проєктів" v={short(b)} s={<span className="mono">{uah(b)}</span>} />
        <Stat l="Проєктів" v={int(rows.length)} />
        <Stat l="Частка в портфелі" v={pct(b, portfolioTotal)} s={`від ${short(portfolioTotal)}`} />
        <Stat l="Галузей" v={new Set(rows.map((p) => p.sector)).size} />
      </div>
      {!rows.length ? <Empty /> : (
        <>
          <h4 className="ch-h">Галузі</h4>
          <HBars items={groupBy(rows, (p) => p.sector).map((g) => ({ key: g.key, label: g.key, count: g.count, budget: g.budget, color: sectorColor(g.key) }))}
            measure="budget" totalCount={rows.length} totalBudget={b} baseLabel="категорії" />
          <h4 className="ch-h">{rows.length < 10 ? `Усі ${rows.length} ${projectsWord(rows.length)}` : "Топ-10 найдорожчих"}</h4>
          <TopList rows={rows} />
        </>
      )}
    </section>
  );
}
