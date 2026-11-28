import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Ctx, AppCtx, makeCtx } from "./state";
import { buildDicts, buildHash, parseHash, projectHash } from "./lib/data";
import { EmbedModal } from "./viz/EmbedModal";
import { PngModal } from "./viz/PngModal";
import { vizById } from "./viz/registry";
import { EMPTY_FILTERS, Filters, Snapshot, View } from "./lib/types";
import { dateUk, dateShort } from "./lib/format";
import { TooltipProvider } from "./components/Tooltip";
import { KvLogo } from "./components/KvLogo";
import { META, dataUrl } from "./lib/load";
import { About, Excluded, Overview, ProjectPage, Projects, Sectors } from "./views/Views";
import { Changes } from "./views/Changes";
import { Hromady } from "./views/Hromady";

const NAV: [View, string][] = [
  ["overview", "Огляд"],
  ["sectors", "Галузі"],
  ["hromady", "Аналітика за громадами"],
  ["projects", "Усі проєкти"],
  ["excluded", "Виключені"],
  ["changes", "Зміни"],
  ["about", "Про дані"],
];

export function App({ snapshots }: { snapshots: Snapshot[] }) {
  const latest = snapshots[snapshots.length - 1];
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  // дата знімка може бути в хеші; за замовчуванням — найновіший
  const preDicts = useMemo(() => buildDicts(latest), [latest]);
  const dateInHash = parseHash(hash, preDicts).date;
  const snap = snapshots.find((s) => s.date === dateInHash) || latest;
  const dicts = useMemo(() => buildDicts(snap), [snap]);
  const route = useMemo(() => parseHash(hash, dicts), [hash, dicts]);
  const dateTok = snap === latest ? undefined : snap.date;

  const write = useCallback((h: string, push: boolean) => {
    const url = location.pathname + location.search + (h || "#overview");
    if (push) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    setHash(h || "#overview");
  }, []);

  const f = route.filters;
  const baseView: View = route.view === "project" ? "projects" : route.view;

  const [embedId, setEmbedId] = useState<string | null>(null);
  const [pngId, setPngId] = useState<string | null>(null);
  const ctx: AppCtx = useMemo(() => {
    const hrefFor = (v: View, patch?: Partial<Filters>) => buildHash(v, { ...f, ...patch }, dicts, dateTok) || "#overview";
    return makeCtx(snap, snapshots, f, route.view, {
      setFilters: (patch, v) => write(buildHash(v ?? baseView, { ...f, ...patch }, dicts, dateTok), false),
      resetFilters: () => write(buildHash(baseView, EMPTY_FILTERS, dicts, dateTok), false),
      go: (v, patch) => { write(hrefFor(v, patch), true); window.scrollTo({ top: 0 }); },
      openProject: (code) => { write(projectHash(code), true); window.scrollTo({ top: 0 }); },
      hrefFor,
      setDate: (d) => {
        // фільтри переносяться за значеннями, бо номери в довідниках різних зрізів можуть відрізнятися
        const t = snapshots.find((s) => s.date === d) || latest;
        write(buildHash(baseView, f, buildDicts(t), d === latest.date ? undefined : d), false);
      },
      openEmbed: (id) => setEmbedId(id),
      openPng: (id) => setPngId(id),
    });
  }, [snap, f, route.view, dicts]);

  useEffect(() => {
    const t = NAV.find(([v]) => v === route.view)?.[1];
    document.title = (t && route.view !== "overview" ? t + " · " : "") + "Проєкти Київщини";
  }, [route.view]);

  let body: React.ReactNode;
  switch (route.view) {
    case "sectors": body = <Sectors />; break;
    case "projects": body = <Projects />; break;
    case "excluded": body = <Excluded />; break;
    case "about": body = <About />; break;
    case "changes": body = <Changes />; break;
    case "hromady": body = <Hromady />; break;
    case "project": body = <ProjectPage code={route.code!} />; break;
    default: body = <Overview />;
  }

  return (
    <Ctx.Provider value={ctx}>
      <TooltipProvider>
        <a className="skip" href="#main">До змісту</a>
        <header className="masthead">
          <div className="wrap mast-inner">
            <div className="brand">
              <p className="kicker"><KvLogo height={26} /><span>дані DREAM</span></p>
              <h1>Проєкти Київщини: <em>куди планують інвестувати</em></h1>
              <p className="lede">
                Єдиний проєктний портфель публічних інвестицій Київської області: що, де і на яку суму заявлено в системі DREAM.
              </p>
            </div>
            <div className="snapdate">
              <span className="kpi-l">Дата зрізу</span>
              {snapshots.length > 1 ? (
                <select aria-label="Дата зрізу" value={snap.date} onChange={(e) => ctx.setDate(e.target.value)}>
                  {snapshots.map((s) => <option key={s.date} value={s.date}>{dateShort(s.date)}</option>)}
                </select>
              ) : (
                <b>{dateUk(snap.date)}</b>
              )}
              <span className="kpi-s">знімок на дату, не поточні дані</span>
              <UpdateBadge />
            </div>
          </div>
          <nav className="tabs" aria-label="Розділи">
            <div className="wrap tabs-inner">
              {NAV.map(([v, l]) => (
                <a key={v} href={ctx.hrefFor(v, v === "excluded" || v === "about" ? {} : {})}
                  aria-current={baseView === v ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    // перехід між розділами зберігає фільтри, але скидає «сторінкові» (галузь/громада у своїх розділах)
                    const patch: Partial<Filters> = {};
                    if (v === "sectors" && baseView !== "sectors") Object.assign(patch, { sector: null, subsector: null });
                    if (v === "hromady" && baseView !== v) Object.assign(patch, { community: null });
                    ctx.go(v, patch);
                  }}>
                  {l}
                </a>
              ))}
            </div>
          </nav>
        </header>
        <main id="main" className="wrap main">{body}</main>
        {embedId && vizById(embedId) && <EmbedModal def={vizById(embedId)!} onClose={() => setEmbedId(null)} />}
        {pngId && vizById(pngId) && <PngModal def={vizById(pngId)!} onClose={() => setPngId(null)} />}
        <footer className="wrap site-foot">
          <p>Першоджерела: <a href={snap.sourceUrl} target="_blank" rel="noopener noreferrer">ЄПП Київської області в DREAM</a> ·{" "}
            <a href="https://dream.gov.ua/ua/region/3098/spp?filter%5Bexportfolio%5D=1" target="_blank" rel="noopener noreferrer">фільтр «Виключено»</a> ·{" "}
            <a href="https://github.com/open-contracting/dream-api-docs" target="_blank" rel="noopener noreferrer">опис API DREAM</a> ·{" "}
            <a href="https://data.humdata.org/dataset/cod-ab-ukr" target="_blank" rel="noopener noreferrer">межі громад (HDX COD-AB)</a>.</p>
          <p>Зріз {dateShort(snap.date)}, файл {snap.sourceFile}. Відкриті дані сайту: <a href={dataUrl("csv/portfolio_included_latest.csv")} download>включені проєкти (CSV)</a> ·{" "}
            <a href={dataUrl("csv/portfolio_excluded_latest.csv")} download>виключені (CSV)</a> · <a href={dataUrl("csv/changelog.csv")} download>журнал змін (CSV)</a>.</p>
          <p>Бюджети — заявлена вартість проєктів, а не виділені чи витрачені кошти.</p>
        </footer>
      </TooltipProvider>
    </Ctx.Provider>
  );
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() {
    if (this.state.err)
      return (
        <div className="wrap main fatal" role="alert">
          <h2>Не вдалося показати сторінку</h2>
          <p>Сталася помилка під час обробки даних: {this.state.err.message}. Оновіть сторінку; якщо помилка повториться, перевірте файл даних і повторіть імпорт.</p>
          <p><a href="#overview" onClick={() => { this.setState({ err: null }); }}>Повернутися до огляду</a></p>
        </div>
      );
    return this.props.children;
  }
}

const dt = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(+d) ? iso : d.toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/** Дата останнього успішного оновлення і стан останньої перевірки (з public/data/status.json). */
function UpdateBadge() {
  const st = META.status;
  if (!st.lastSuccess && !st.lastAttempt) return null;
  const apiProblem = st.api && st.api.ok === false;
  return (
    <span className={"upd" + (st.lastResult && st.lastResult !== "ok" ? " upd-warn" : "")}>
      Оновлено: {dt(st.lastSuccess)}
      {st.lastResult === "error" && <><br />Остання спроба {dt(st.lastAttempt)} не вдалася — показано останні перевірені дані.</>}
      {apiProblem && <><br />API DREAM під час перевірки {dt(st.api!.checkedAt)} не відповів{st.api!.lastOk ? `; востаннє відповідав ${dt(st.api!.lastOk)}` : ""}.</>}
      {st.api?.ok && <><br />API DREAM перевірено {dt(st.api.checkedAt)}.</>}
    </span>
  );
}
