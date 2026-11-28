import React, { useState } from "react";
import { useApp } from "../state";
import { communityKey, groupBy, knownBudgets, median, sumBudget, topByBudget, projectHash } from "../lib/data";
import { dateUk, int, pct, projectsWord, short, shortInitiator, uah, dateShort } from "../lib/format";
import { sectorColor, UNDETERMINED_LABEL, MULTIPLE_PREFIX } from "../config/sectors";
import { BarItem, BudgetHistogram, Empty, HBars, ShareStrip, Toggle, Treemap } from "../components/Charts";
import { ProjectTable } from "../components/ProjectTable";
import { FilterBar } from "../components/FilterBar";
import { Project } from "../lib/types";
import { GEO } from "../lib/geo";
import { Viz } from "../viz/Viz";
import { META, API_STATUS, API_STATUS_DETAILS, ChangeEntry, dataUrl } from "../lib/load";

export const DISCLAIMER = "Бюджети відображають заявлену вартість проєктів у DREAM і не означають, що кошти вже виділені або витрачені.";

export function Panel({ title, sub, aside, children, wide }: { title: string; sub?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={"panel" + (wide ? " panel-wide" : "")}>
      <header className="panel-head">
        <div>
          <h3>{title}</h3>
          {sub && <p className="panel-sub">{sub}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

export const sectorItems = (rows: Project[]): BarItem[] =>
  groupBy(rows, (p) => p.sector).map((g) => ({ key: g.key, label: g.key, count: g.count, budget: g.budget, color: sectorColor(g.key) }));

export function communityItems(rows: Project[]): BarItem[] {
  return groupBy(rows, communityKey).map((g) => {
    const special = g.key === UNDETERMINED_LABEL || g.key.startsWith(MULTIPLE_PREFIX);
    return {
      key: g.key, label: g.key, count: g.count, budget: g.budget, muted: special,
      note: g.key === UNDETERMINED_LABEL ? "Громаду у файлі не визначено. Запис входить у загальні підсумки, але не в рейтинг громад."
        : special ? "Один проєкт охоплює кілька громад; бюджет не ділиться між ними." : undefined,
    };
  });
}

export function Kpis({ rows, total, label }: { rows: Project[]; total?: number; label?: string }) {
  const { snap } = useApp();
  const sectors = new Set(rows.map((p) => p.sector).filter(Boolean)).size;
  const comms = new Set(rows.filter((p) => p.communityStatus === "single").map((p) => p.community)).size;
  const undet = rows.filter((p) => p.communityStatus === "undetermined").length;
  const multi = rows.filter((p) => p.communityStatus === "multiple").length;
  const b = sumBudget(rows);
  return (
    <div className="kpis">
      <div className="kpi kpi-lead">
        <span className="kpi-l">Сумарний бюджет{label ? ` · ${label}` : ""}</span>
        <span className="kpi-v">{short(b)}</span>
        <span className="kpi-s mono">{uah(b)}</span>
        {total != null && total !== b && <span className="kpi-s">{pct(b, total)} від {short(total)} включеного портфеля</span>}
      </div>
      <div className="kpi"><span className="kpi-l">Проєктів</span><span className="kpi-v">{int(rows.length)}</span><span className="kpi-s">дані на {dateShort(snap.date)}</span></div>
      <div className="kpi"><span className="kpi-l">Галузей</span><span className="kpi-v">{sectors}</span></div>
      <div className="kpi"><span className="kpi-l">Визначених громад</span><span className="kpi-v">{comms}</span>{multi > 0 && <span className="kpi-s">+ {multi} {projectsWord(multi)} на кілька громад</span>}</div>
      <div className="kpi"><span className="kpi-l">Без визначеної громади</span><span className="kpi-v">{int(undet)}</span><span className="kpi-s">{projectsWord(undet)}</span></div>
    </div>
  );
}

export function TopList({ rows, n = 10 }: { rows: Project[]; n?: number }) {
  const { openProject } = useApp();
  const top = topByBudget(rows, n);
  const total = sumBudget(rows);
  if (!top.length) return <Empty />;
  const max = top[0].budget!;
  return (
    <>
      {rows.length < n && <p className="panel-sub">У вибірці {int(rows.length)} {projectsWord(rows.length)} — показано всі.</p>}
      <ol className="toplist">
        {top.map((p, i) => (
          <li key={p.code}>
            <span className="tl-rank">{i + 1}</span>
            <div className="tl-body">
              <a href={projectHash(p.code)} onClick={(e) => { e.preventDefault(); openProject(p.code); }} className="tl-name">{p.name}</a>
              <span className="tl-meta"><span className="sw" style={{ background: sectorColor(p.sector) }} />{p.sector} · {communityKey(p)}</span>
              <span className="tl-bar"><span style={{ width: `${(p.budget! / max) * 100}%`, background: sectorColor(p.sector) }} /></span>
            </div>
            <span className="tl-val"><b>{short(p.budget)}</b><small>{pct(p.budget!, total)} вибірки</small></span>
          </li>
        ))}
      </ol>
    </>
  );
}

export function StagePanel({ rows }: { rows: Project[] }) {
  const stages = groupBy(rows, (p) => p.stage ?? "Стадію не вказано").sort((a, b) => b.count - a.count);
  const colors = ["var(--accent)", "var(--accent-2)", "var(--muted-mark)"];
  return (
    <ShareStrip unit="count" total={rows.length}
      parts={stages.map((g, i) => ({ label: g.key, value: g.count, budget: g.budget, color: colors[i] || "var(--muted-mark)" }))} />
  );
}

/* ───────── Огляд ───────── */
export function Overview() {
  const { snap } = useApp();
  return (
    <>
      <FilterBar />
      <Viz id="overviewKpis" bare />
      <p className="disclaimer">{DISCLAIMER}</p>
      <div className="grid">
        <Viz id="overviewSectorBudget" />
        <Viz id="overviewTop10" />
        <Viz id="overviewTreemap" />
        <Viz id="overviewHromady" />
        <Viz id="overviewBudgetBins" />
        <Viz id="overviewStages" />
      </div>
      <p className="foot-note">Дані на {dateUk(snap.date)}, файл {snap.sourceFile}. Детальніше — у розділі «Про дані».</p>
    </>
  );
}

export function OverviewKpisBody() {
  const { included, portfolioTotal } = useApp();
  return <Kpis rows={included} total={portfolioTotal} />;
}
export function SectorBudgetBody() {
  const { included, go } = useApp();
  return <HBars items={sectorItems(included)} measure="budget" totalCount={included.length} totalBudget={sumBudget(included)} baseLabel="у вибірці" onPick={(k) => go("sectors", { sector: k, subsector: null })} />;
}
export function TopIncludedBody() {
  const { included } = useApp();
  return <TopList rows={included} />;
}
export function TreemapBody() {
  const { included, go, openProject } = useApp();
  return <Treemap rows={included} onSector={(s) => go("sectors", { sector: s, subsector: null })} onProject={openProject} />;
}
export function OverviewHromadyBody() {
  const { included, go, embed } = useApp();
  const [cm, setCm] = useState<"budget" | "count">("budget");
  const total = sumBudget(included);
  return (
    <>
      <div className="body-controls"><Toggle label="Показник" value={cm} onChange={setCm} options={[["budget", "Бюджет"], ["count", "Кількість"]]} /></div>
      <HBars items={communityItems(included).filter((i) => !i.muted)} measure={cm} totalCount={included.length} totalBudget={total} baseLabel="у вибірці" limit={12}
        onPick={(k) => go("hromady", { community: k })} />
      <CommunityRemainder rows={included} total={total} />
      {!embed && <p className="more"><a href="#hromady" onClick={(e) => { e.preventDefault(); go("hromady"); }}>Карта й повний рейтинг громад →</a></p>}
    </>
  );
}
export function BudgetBinsBody() {
  const { included, setFilters } = useApp();
  return <BudgetHistogram rows={included} onBin={(i) => setFilters({ bmin: i === 0 ? null : i, bmax: i + 1 >= 8 ? null : i + 1 })} />;
}
export function StagesIncludedBody() {
  const { included } = useApp();
  return <StagePanel rows={included} />;
}

export function CommunityRemainder({ rows, total }: { rows: Project[]; total: number }) {
  const { go } = useApp();
  const und = rows.filter((p) => p.communityStatus === "undetermined");
  const mul = rows.filter((p) => p.communityStatus === "multiple");
  if (!und.length && !mul.length) return null;
  return (
    <ul className="remainder">
      {und.length > 0 && (
        <li>
          <button type="button" className="linkish" onClick={() => go("hromady", { community: UNDETERMINED_LABEL })}>{UNDETERMINED_LABEL}</button>:{" "}
          {int(und.length)} {projectsWord(und.length)}, {short(sumBudget(und))} ({pct(sumBudget(und), total)} вибірки). У рейтинг не входять, у підсумки — входять.
        </li>
      )}
      {mul.length > 0 && <li>Кілька громад одночасно: {int(mul.length)} {projectsWord(mul.length)}, {short(sumBudget(mul))}. Бюджет не розподіляється між громадами.</li>}
    </ul>
  );
}

/* ───────── Галузі ───────── */
export function Sectors() {
  const { included, filters, go, portfolioTotal } = useApp();
  if (filters.sector) return <SectorDetail />;
  const groups = groupBy(included, (p) => p.sector).sort((a, b) => b.budget - a.budget);
  return (
    <>
      <FilterBar />
      <div className="grid">
        <Viz id="sectorsChart" />
      </div>
      {!groups.length ? <Empty /> : (
        <div className="cards">
          {groups.map((g) => (
            <button type="button" key={g.key} className="card" onClick={() => go("sectors", { sector: g.key })} style={{ ["--c" as any]: sectorColor(g.key) }}>
              <span className="card-title">{g.key}</span>
              <span className="card-v">{short(g.budget)}</span>
              <span className="card-s">{int(g.count)} {projectsWord(g.count)} · {pct(g.budget, portfolioTotal)} портфеля</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function SectorsChartBody() {
  const { included, go } = useApp();
  const [m, setM] = useState<"count" | "budget">("count");
  return (
    <>
      <div className="body-controls"><Toggle label="Показник" value={m} onChange={setM} options={[["count", "Кількість"], ["budget", "Бюджет"]]} /></div>
      <HBars items={sectorItems(included)} measure={m} totalCount={included.length} totalBudget={sumBudget(included)} baseLabel="у вибірці" onPick={(k) => go("sectors", { sector: k })} />
    </>
  );
}

export function Stat({ l, v, s }: { l: string; v: React.ReactNode; s?: React.ReactNode }) {
  return <div className="kpi"><span className="kpi-l">{l}</span><span className="kpi-v">{v}</span>{s && <span className="kpi-s">{s}</span>}</div>;
}

function SectorDetail() {
  const { included, filters, go, portfolioTotal, setFilters } = useApp();
  const name = filters.sector!;
  const rows = included;
  const b = sumBudget(rows);
  const known = knownBudgets(rows);
  const mean = known.length ? known.reduce((a, x) => a + x, 0) / known.length : null;
  const med = median(known);
  const subs = groupBy(rows, (p) => p.subsector);
  return (
    <>
      <nav className="crumbs"><a href="#sectors" onClick={(e) => { e.preventDefault(); go("sectors", { sector: null, subsector: null }); }}>← Усі галузі</a></nav>
      <header className="detail-head" style={{ ["--c" as any]: sectorColor(name) }}>
        <span className="eyebrow">Галузь</span>
        <h2>{name}</h2>
      </header>
      <FilterBar />
      <div className="kpis">
        <Stat l="Загальний бюджет" v={short(b)} s={<span className="mono">{uah(b)}</span>} />
        <Stat l="Проєктів" v={int(rows.length)} />
        <Stat l="Частка в портфелі" v={pct(b, portfolioTotal)} s={`від ${short(portfolioTotal)} усіх включених`} />
        <Stat l="Середній бюджет" v={short(mean)} s={`за ${known.length} записами з відомою вартістю`} />
        <Stat l="Медіанний бюджет" v={short(med)} s="половина проєктів дешевша" />
      </div>
      <p className="disclaimer">{DISCLAIMER}</p>
      <div className="grid">
        <Viz id="sectorCommunities" />
        <Viz id="sectorTop10" />
        {subs.length > 1 && <Viz id="sectorSubsectors" />}
      </div>
      <Viz id="sectorTable" />
    </>
  );
}

export function SectorCommunitiesBody() {
  const { included, setFilters } = useApp();
  return <HBars items={communityItems(included)} measure="budget" totalCount={included.length} totalBudget={sumBudget(included)} baseLabel="галузі у вибірці" onPick={(k) => setFilters({ community: k })} />;
}
export function SectorSubsectorsBody() {
  const { included, filters, setFilters } = useApp();
  const subs = groupBy(included, (p) => p.subsector);
  return <HBars items={subs.map((g) => ({ key: g.key, label: g.key, count: g.count, budget: g.budget, color: sectorColor(filters.sector) }))} measure="budget"
    totalCount={included.length} totalBudget={sumBudget(included)} baseLabel="галузі у вибірці" onPick={(k) => setFilters({ subsector: k })} />;
}
export function IncludedTableBody() {
  const { included } = useApp();
  return <ProjectTable rows={included} csvName="DREAM_Kyivshchyna_vybirka.csv" />;
}
export function ExcludedSectorsBody() {
  const { excluded } = useApp();
  return <HBars items={sectorItems(excluded)} measure="budget" totalCount={excluded.length} totalBudget={sumBudget(excluded)} baseLabel="виключених у вибірці" />;
}
export function ExcludedTopBody() {
  const { excluded } = useApp();
  return <TopList rows={excluded} />;
}
export function ExcludedTableBody() {
  const { excluded } = useApp();
  return <ProjectTable rows={excluded} csvName="DREAM_Kyivshchyna_vykliucheni.csv" />;
}

/* ───────── Усі проєкти ───────── */
export function Projects() {
  const { included } = useApp();
  return (
    <>
      <FilterBar />
      <p className="disclaimer">{DISCLAIMER}</p>
      <Viz id="projectsTable" bare />
    </>
  );
}

/* ───────── Виключені ───────── */
export function Excluded() {
  const { excluded, snap, openProject } = useApp();
  const b = sumBudget(excluded);
  return (
    <>
      <header className="detail-head">
        <span className="eyebrow">Окремий перелік</span>
        <h2>Записи у фільтрі «Виключено»</h2>
        <p className="lede">
          Це {int(snap.excluded.length)} записів, які на {dateUk(snap.date)} показував фільтр «Виключено» на сторінці портфеля Київщини в DREAM.
          Їхні бюджети не додаються до основного портфеля. Причин і дат виключення в джерелі немає, тому вони тут не вказуються.
        </p>
      </header>
      <FilterBar dataset="excluded" />
      <div className="kpis">
        <Stat l="Сума бюджетів виключених" v={short(b)} s={<span className="mono">{uah(b)}</span>} />
        <Stat l="Записів" v={int(excluded.length)} />
        <Stat l="Галузей" v={new Set(excluded.map((p) => p.sector)).size} />
      </div>
      <div className="grid">
        <Viz id="excludedSectors" />
        <Viz id="excludedTop10" />
      </div>
      <Viz id="excludedTable" bare />
    </>
  );
}

/* ───────── Картка проєкту ───────── */
export function ProjectPage({ code }: { code: string }) {
  const { snap, go } = useApp();
  const inc = snap.included.find((p) => p.code === code);
  const exc = snap.excluded.find((p) => p.code === code);
  const p = inc || exc;
  const [copied, setCopied] = useState("");
  if (!p) {
    return (
      <div className="detail-head">
        <h2>Проєкт не знайдено</h2>
        <p className="lede">У знімку {dateShort(snap.date)} немає запису з кодом {code}. Перевірте посилання або оберіть проєкт у таблиці.</p>
        <p><button type="button" className="btn" onClick={() => go("projects")}>До всіх проєктів</button></p>
      </div>
    );
  }
  const link = location.href.split("#")[0] + projectHash(p.code);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied("Посилання скопійовано"); }
    catch { setCopied("Скопіюйте посилання вручну: " + link); }
  };
  const rows: [string, React.ReactNode][] = [
    ["Галузь", <><span className="sw" style={{ background: sectorColor(p.sector) }} />{p.sector ?? "немає даних"}</>],
    ["Підсектор", p.subsector ?? "немає даних"],
    ["Громада", communityKey(p)],
    ["Громада (як у джерелі)", p.communityRaw ?? "немає даних"],
    ["Територія (як у джерелі)", p.territory ?? "немає даних"],
    ["Ініціатор", p.initiator ?? "немає даних"],
    ["Бюджет проєкту", p.budget == null ? "немає даних" : uah(p.budget)],
    ["Вартість активного рішення", p.activeCost == null ? "немає даних" : uah(p.activeCost)],
    ["Стадія підготовки", p.stage ?? "немає даних"],
    ["Входження до ЄПП", p.portfolio ?? "немає даних"],
    ["Код DREAM", <span className="mono">{p.code}</span>],
    ["Дата оновлення запису", p.updated ? dateShort(p.updated) : <span className="muted">недостовірна у файлі{p.updatedRaw ? ` (значення ${p.updatedRaw})` : ""}; див. «Про дані»</span>],
    ...Object.entries(p.extra || {}).map(([k, v]) => [k, v] as [string, React.ReactNode]),
    ["Дата зрізу даних", dateShort(snap.date)],
  ];
  return (
    <article className="project">
      <nav className="crumbs"><a href="#projects" onClick={(e) => { e.preventDefault(); history.length > 1 ? history.back() : go(exc ? "excluded" : "projects"); }}>← Назад</a></nav>
      <header className="detail-head" style={{ ["--c" as any]: sectorColor(p.sector) }}>
        <span className="eyebrow">{exc ? "Запис у фільтрі «Виключено»" : "Включений проєкт"} · {p.sector}</span>
        <h2 className="project-title">{p.name}</h2>
        <p className="project-budget"><b>{p.budget == null ? "Бюджет: немає даних" : uah(p.budget)}</b><span>заявлений бюджет проєкту</span></p>
        <div className="actions">
          {p.url && <a className="btn btn-primary" href={p.url} target="_blank" rel="noopener noreferrer">Відкрити у DREAM ↗</a>}
          <button type="button" className="btn" onClick={copy}>Копіювати посилання</button>
          {copied && <span className="muted" role="status">{copied}</span>}
        </div>
      </header>
      <dl className="fields">
        {rows.map(([k, v]) => (<React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>))}
      </dl>
      <ApiBlock code={p.code} />
      <ProjectHistory code={p.code} />
      <p className="disclaimer">{DISCLAIMER} Бюджет проєкту і вартість активного рішення — різні показники DREAM; сайт їх не підсумовує.</p>
    </article>
  );
}

/* ───────── Про дані ───────── */
export function About() {
  const { snap, snapshots, portfolioTotal } = useApp();
  const agg = snap.summary.dreamAggregateBudget;
  const notes = snap.summary.notes;
  const und = snap.included.filter((p) => p.communityStatus === "undetermined").length;
  const undCode = snap.included.filter((p) => p.communityStatus === "undetermined" && p.communityCode).length;
  const mul = snap.included.filter((p) => p.communityStatus === "multiple");
  const dupNames = Object.entries(snap.included.reduce<Record<string, number>>((a, p) => ((a[p.name] = (a[p.name] || 0) + 1), a), {})).filter(([, n]) => n > 1);
  return (
    <article className="about prose">
      <header className="detail-head"><span className="eyebrow">Методологія</span><h2>Про дані</h2></header>

      <h3>Джерело</h3>
      <ul>
        <li>Файл: <span className="mono">{snap.sourceFile}</span>, дата зрізу — {dateUk(snap.date)}{snap.sourceModified && snap.sourceModified > snap.date ? <>; файл востаннє збережено {dateShort(snap.sourceModified)} (дані зрізу після цього уточнювали)</> : null}. Це знімок на вказану дату, а не поточні дані.</li>
        <li>Джерело: <a href={snap.sourceUrl} target="_blank" rel="noopener noreferrer">{snap.sourceUrl}</a> — Єдиний проєктний портфель публічних інвестицій Київської області в DREAM.</li>
        {snap.summary.links.filter((l) => l.url !== snap.sourceUrl).map((l) => (
          <li key={l.url}>{l.label}: <a href={l.url} target="_blank" rel="noopener noreferrer">{l.url}</a></li>
        ))}
        {snap.sheets && <li>Аркуші з проєктами: «{snap.sheets.included}» (включені){snap.sheets.excluded && <> і «{snap.sheets.excluded}» (фільтр «Виключено»)</>}. Імпорт розпізнає їх за вмістом колонок, а не за назвою.</li>}
        <li>Зрізів у сайті: {snapshots.length} — {snapshots.map((s) => `${dateShort(s.date)} (${s.sourceFile})`).join("; ")}. {snapshots.length < 2 ? "Динаміку не показано: один файл не дає підстав порівнювати дати." : "Порівняння в розділі «Зміни» рахується з рядків двох сусідніх зрізів."}</li>
      </ul>

      <h3>Як оновлюються дані</h3>
      <ul>
        <li>Склад портфеля, бюджети, громади й стадії беруться з Excel-вивантажень портфеля Київщини в DREAM. Кожне вивантаження стає окремим історичним зрізом; попередні зрізи не змінюються й не видаляються.</li>
        <li>Щотижня автоматичний збір також звертається до публічного API DREAM (<a href="https://github.com/open-contracting/dream-api-docs" target="_blank" rel="noopener noreferrer">опис API</a>) і для проєктів портфеля, знайдених за кодом DREAM, оновлює статус, етап, терміни й суми за API. Ці дані показано в картці проєкту окремо: API не містить ознаки входження до портфеля області, тому склад портфеля з нього не береться.</li>
        <li>Зміни між зрізами й перевірками фіксуються в журналі за унікальними кодами DREAM: нові й вилучені проєкти, переходи у «Виключено», зміни бюджетів, стадій, статусів, термінів та інших полів.</li>
        <li>Якщо джерело недоступне або завантаження виглядає неповним (наприклад, різко поменшало проєктів), нові дані не записуються, а сайт показує останні перевірені.</li>
        <li>Останнє успішне оновлення: {META.status.lastSuccess ? new Date(META.status.lastSuccess).toLocaleString("uk-UA") : "—"}.{META.status.messages?.length ? <> Повідомлення останньої перевірки: {META.status.messages.join(" ")}</> : null}</li>
      </ul>

      <h3>Відкриті дані сайту</h3>
      <ul>
        <li><a href={dataUrl("csv/portfolio_included_latest.csv")} download>Включені проєкти, найновіший зріз (CSV)</a> · <a href={dataUrl("csv/portfolio_excluded_latest.csv")} download>Записи у фільтрі «Виключено» (CSV)</a> · <a href={dataUrl("csv/changelog.csv")} download>Журнал змін (CSV)</a></li>
        <li>Машиночитні файли: <a href={dataUrl("manifest.json")}>перелік зрізів</a>, <a href={dataUrl("changelog.json")}>журнал змін (JSON)</a>, <a href={dataUrl("status.json")}>стан оновлення</a>{META.api ? <>, <a href={dataUrl("api/latest.json")}>дані API</a></> : null}. Кожен зріз — окремий файл у теці data/snapshots/.</li>
        <li>CSV — з роздільником «;» і кодуванням UTF-8, відкриваються в Excel. Порожні клітинки означають відсутність даних, а не нуль.</li>
      </ul>

      <h3>Як рахуються показники</h3>
      <ul>
        <li>Основний огляд — лише {int(snap.included.length)} включених проєктів з аркуша включених проєктів. Записи фільтра «Виключено» показано окремо, їхні бюджети до портфеля не додаються.</li>
        <li>Усі кількості, суми, частки, середні, медіани й рейтинги сайт обчислює з рядків файлу під час відкриття сторінки. Підсумки вручну не задаються.</li>
        <li>Сумарний бюджет — сума колонки «Бюджет проєкту, грн». Колонка «Вартість активного рішення, грн» показується окремо і ніколи не додається до бюджету.</li>
        <li>Частки в підказках завжди підписано: від якої суми чи кількості їх пораховано (вибірка, галузь, громада або весь включений портфель).</li>
        <li>Середній і медіанний бюджет рахуються лише за записами з відомою вартістю.</li>
        <li>Галузь і підсектор показано так, як у джерелі, навіть якщо назва проєкту здається нетиповою для галузі.</li>
        <li>Стадія підготовки (Інвестиційне ТЕО, Попереднє інвестиційне ТЕО) — етап підготовки документації, а не будівництва.</li>
      </ul>

      <h3>Бюджет ≠ фінансування</h3>
      <p>Бюджет проєкту в DREAM — заявлена вартість. Він не означає підтвердженого фінансування чи фактичних видатків.</p>

      <h3>Пропуски і громади</h3>
      <ul>
        <li>Відсутні значення не замінюються нулями: у таблиці вони позначені «немає даних», у сортуванні опиняються внизу, у середніх не враховуються.</li>
        <li>Громада визначається лише за колонкою громади у файлі; за адресами в назвах проєктів її не визначали. Для {int(und)} включених записів громаду не визначено{undCode ? ` (${und - undCode} з позначкою «Не визначено в геоданих DREAM» і ${undCode} — лише з кодом громади без назви)` : ""} — вони в категорії «{UNDETERMINED_LABEL}» і входять у всі загальні підсумки, але не в рейтинг громад.</li>
        {mul.length > 0 && <li>{mul.length} {projectsWord(mul.length)} прив’язано одразу до кількох громад ({mul.map((p) => p.communities.length).join(", ")}). Такі записи винесено в окрему категорію «{MULTIPLE_PREFIX}», а бюджет не ділиться між громадами, бо в джерелі немає підстав для поділу.</li>}
        <li>Однакові назви з різними кодами DREAM — окремі записи{dupNames.length ? ` (у файлі таких назв: ${dupNames.length})` : ""}.</li>
      </ul>

      <h3>Географія і карта громад</h3>
      <ul>
        <li>Межі громад і районів: {GEO.source.boundaries} (<a href={GEO.source.boundariesUrl} target="_blank" rel="noopener noreferrer">HDX</a>, ліцензія {GEO.source.license}); взято з <a href={GEO.source.repo} target="_blank" rel="noopener noreferrer">репозиторію ua-settlements</a>, коміт {GEO.source.repoCommit}. Підготовлено для сайту {dateShort(GEO.source.builtAt)}: {GEO.source.simplification}.</li>
        <li>Довідник населених пунктів: КАТОТТГ ({GEO.source.codifier}) з того самого репозиторію.</li>
        {GEO.source.notes.map((n) => <li key={n}>{n}</li>)}
        <li>Проєкт прив’язується до громади лише за даними запису: назвою громади у файлі; якщо назва в області повторюється (дві Калинівські громади) — за населеним пунктом у колонці «Територія» або районом, названим у назві проєкту. Якщо громаду у файлі не вказано, але населений пункт належить лише одній громаді, проєкт ставиться на карту з позначкою «прив’язано сайтом». Місце реєстрації ініціатора не використовується.</li>
        <li>Проєкти кількох громад, районного й обласного рівня та розташовані в м. Києві на карті не зафарбовуються і показані окремими переліками; вартість кожного проєкту враховано один раз. Координат окремих проєктів у даних немає, тож точками вони не позначаються.</li>
      </ul>

      <h3>Виявлені розбіжності</h3>
      <ul>
        <li>Сума бюджетів {int(snap.included.length)} карток: <b>{uah(portfolioTotal)}</b>. {agg != null && <>Агрегований показник DREAM, наведений у файлі: <b>{uah(agg)}</b>. Різниця — {uah(portfolioTotal - agg)}. На сайті використано суму окремих карток; агрегат DREAM показано тут для довідки й не замінює її.</>}</li>
        {snap.issues.map((i) => <li key={i}>{i}</li>)}
        {undCode > 0 && <li>Число записів без громади залежить від того, чи враховувати записи, де DREAM подає лише код громади: без них — {int(und - undCode)}, з ними — {int(und)}. Сайт рахує {int(und)}, бо назви громади немає в обох випадках.</li>}
      </ul>
      {(snap.summary.sectorTable || []).some((r) => r.dreamAggregate != null) && (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Сума карток і агрегат DREAM за галузями">
          <table className="ptable rank" style={{ minWidth: 560 }}>
            <thead><tr><th scope="col">Галузь</th><th scope="col" className="num">Сума карток, грн</th><th scope="col" className="num">Агрегат DREAM, грн</th><th scope="col" className="num">Різниця, грн</th></tr></thead>
            <tbody>
              {snap.summary.sectorTable!.map((r) => (
                <tr key={r.sector}><td>{r.sector}</td><td className="num">{uah(r.budget)}</td><td className="num">{uah(r.dreamAggregate)}</td>
                  <td className="num">{r.budget != null && r.dreamAggregate != null ? uah(r.budget - r.dreamAggregate) : "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(snap.toVerify || []).length > 0 && (
        <>
          <h3>Питання до перевірки (аркуш «Потребує перевірки» у файлі)</h3>
          <dl className="notes">
            {snap.toVerify!.map((r, k) => (<React.Fragment key={k}><dt>{r["Категорія"]}</dt><dd>{r["Опис"]}{r["Що перевірити / кого запитати"] && <> <span className="muted">Що перевірити: {r["Що перевірити / кого запитати"]}</span></>}</dd></React.Fragment>))}
          </dl>
        </>
      )}

      {notes.length > 0 && (
        <>
          <h3>Примітки укладача файлу (аркуш «Зведення»)</h3>
          <dl className="notes">
            {notes.map((n) => (<React.Fragment key={n.label}><dt>{n.label}</dt><dd>{n.text}</dd></React.Fragment>))}
          </dl>
        </>
      )}

      <h3>Автоматичні перевірки під час імпорту</h3>
      <ul className="checks">
        {snap.checks.map((c) => (
          <li key={c.label} className={c.ok ? "ok" : "bad"}><span aria-hidden="true">{c.ok ? "✓" : "!"}</span> <b>{c.label}</b> — {c.detail}<span className="sr">{c.ok ? " (пройдено)" : " (розбіжність)"}</span></li>
        ))}
      </ul>
      <p className="muted">Імпортовано {snap.importedAt.replace("T", " ")}.</p>
    </article>
  );
}

/** Дані з публічного API DREAM (якщо проєкт знайдено за кодом). Окремо від даних портфеля. */
function ApiBlock({ code }: { code: string }) {
  const card = META.api?.projects?.[code];
  if (!card) {
    return (
      <section className="api-box">
        <h3>Дані API DREAM</h3>
        <p className="panel-sub">{META.api ? "Цей проєкт не знайдено в публічному API DREAM за кодом." : "API DREAM ще не перевірявся або був недоступний; статус і терміни з API з’являться після успішної перевірки."}</p>
      </section>
    );
  }
  const d = (x: string | null) => (x ? dateShort(x) : "немає даних");
  const rows: [string, React.ReactNode][] = [
    ["Статус", card.status ? API_STATUS[card.status] || card.status : "немає даних"],
    ["Етап", card.statusDetails ? API_STATUS_DETAILS[card.statusDetails] || card.statusDetails : "немає даних"],
    ["Плановий період за бюджетом", card.periodStart || card.periodEnd ? `${d(card.periodStart)} — ${d(card.periodEnd)}` : "немає даних"],
    ["Бюджет за API (лише суми в гривнях)", card.budgetUAH == null ? "немає даних" : uah(card.budgetUAH)],
    ["Джерела фінансування за API (гривні)", card.financeUAH == null ? "немає даних" : uah(card.financeUAH)],
    ["Оновлення картки в DREAM", d(card.updated)],
  ];
  return (
    <section className="api-box">
      <h3>Дані API DREAM</h3>
      <p className="panel-sub">Перевірено {META.api?.checkedAt ? new Date(META.api.checkedAt).toLocaleDateString("uk-UA") : "—"}. Ці показники беруться з публічного API окремо від портфеля й не підміняють його бюджет.</p>
      <dl className="fields">{rows.map(([k, v]) => (<React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>))}</dl>
    </section>
  );
}

export const KIND_TEXT: Record<ChangeEntry["kind"], string> = {
  added: "новий у портфелі", added_excluded: "новий у «Виключено»", removed: "вилучено з портфеля", removed_excluded: "зник із «Виключено»",
  moved_to_excluded: "перейшов у «Виключено»", returned: "повернувся до портфеля", changed: "зміна",
};
export const fmtVal = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "number" ? uah(v) : String(v));

function ProjectHistory({ code }: { code: string }) {
  const rows = META.changelog.filter((e) => e.code === code);
  return (
    <section className="hist-box">
      <h3>Історія змін</h3>
      {!rows.length ? <p className="panel-sub">Змін цього проєкту між зрізами не зафіксовано.</p> : (
        <ul className="ch-list">
          {rows.map((e, i) => (
            <li key={i}><span className="mono">{dateShort(e.date)}</span> · <span className="kind-tag">{KIND_TEXT[e.kind]}</span>
              {e.fieldLabel && <> · {e.fieldLabel}: {fmtVal(e.before)} → {fmtVal(e.after)}</>} <span className="muted">({e.source})</span></li>
          ))}
        </ul>
      )}
      <p className="panel-sub"><a href={dataUrl("csv/changelog.csv")} download>Увесь журнал змін (CSV)</a></p>
    </section>
  );
}
