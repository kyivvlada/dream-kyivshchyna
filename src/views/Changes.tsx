import React, { useMemo, useState } from "react";
import { useApp } from "../state";
import { compare, GEO_KEYS, FieldChange } from "../lib/compare";
import { dateShort, dateUk, int, projectsWord, short, uah, plural } from "../lib/format";
import { communityKey, projectHash } from "../lib/data";
import { sectorColor } from "../config/sectors";
import { Project } from "../lib/types";
import { META, dataUrl } from "../lib/load";
import { KIND_TEXT, fmtVal } from "./Views";

const signed = (v: number, f: (x: number) => string) => (v > 0 ? "+" : v < 0 ? "−" : "") + f(Math.abs(v));

function ProjList({ rows, empty }: { rows: Project[]; empty: string }) {
  const { openProject } = useApp();
  if (!rows.length) return <p className="muted ch-none">{empty}</p>;
  return (
    <ul className="ch-list">
      {rows.map((p) => (
        <li key={p.code}>
          <a href={projectHash(p.code)} onClick={(e) => { e.preventDefault(); openProject(p.code); }}>{p.name}</a>
          <span className="muted"> · {p.sector} · {communityKey(p)} · {uah(p.budget)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Changes() {
  const { snap, snapshots, setDate, openProject } = useApp();
  const i = snapshots.findIndex((s) => s.date === snap.date);
  const prev = i > 0 ? snapshots[i - 1] : null;
  const c = useMemo(() => (prev ? compare(prev, snap) : null), [prev, snap]);

  if (!prev || !c) {
    return (
      <>
      <div className="detail-head">
        <span className="eyebrow">Порівняння зрізів</span>
        <h2>Немає попереднього зрізу</h2>
        <p className="lede">Зріз {dateShort(snap.date)} найраніший у сайті, тому порівнювати його нема з чим.
          {snapshots.length > 1 && <> Оберіть пізнішу дату: <button type="button" className="linkish" onClick={() => setDate(snapshots[snapshots.length - 1].date)}>{dateShort(snapshots[snapshots.length - 1].date)}</button>.</>}</p>
      </div>
      <Journal />
      </>
    );
  }

  const budgetChanges = c.changes.filter((x) => x.key === "budget");
  const geoChanges = c.changes.filter((x) => GEO_KEYS.includes(x.key));
  const otherChanges = c.changes.filter((x) => x.key !== "budget" && !GEO_KEYS.includes(x.key));
  const geoProjects = new Set(geoChanges.map((x) => x.code)).size;
  // файл раннього зрізу збережено пізніше за дату пізнього зрізу: розбіжності можуть походити з правок файлу
  const revised = [prev, snap].filter((s) => s.sourceModified && s.sourceModified > snap.date);
  const log = snap.changeLog || [];
  const tiles: [string, number][] = [
    ["Нових включених", c.added.length],
    ["Перейшли у «Виключено»", c.movedOut.length],
    ["Повернулися з «Виключено»", c.returned.length],
    ["Зникли з обох переліків", c.vanished.length],
    ["Змін бюджету", budgetChanges.length],
    ["Інших змін полів", otherChanges.length],
    ["Записів зі зміною громади чи території", geoProjects],
  ];
  const nothing = !c.added.length && !c.movedOut.length && !c.returned.length && !c.vanished.length && !c.addedExcluded.length && !c.changes.length;

  return (
    <>
      <header className="detail-head">
        <span className="eyebrow">Порівняння зрізів</span>
        <h2>Що змінилося з {dateShort(prev.date)} до {dateShort(snap.date)}</h2>
        <p className="lede">
          Період — {c.days} {plural(c.days, "день", "дні", "днів")}. Сайт порівнює записи обох файлів за кодом DREAM: склад переліків і поля
          (назва, галузь, підсектор, громада, територія, ініціатор, бюджет, вартість активного рішення, стадія). Порівняння охоплює весь портфель; фільтри тут не діють. Сайт показує, чим відрізняються файли; чи сталася зміна саме в DREAM, видно лише з картки проєкту.
        </p>
      </header>

      {revised.length > 0 && (
        <p className="callout callout-warn">
          {revised.map((r) => <React.Fragment key={r.date}>Файл зрізу {dateShort(r.date)} ({r.sourceFile}) востаннє збережено {dateShort(r.sourceModified!)} — пізніше, ніж зібрано зріз {dateShort(snap.date)}. </React.Fragment>)}
          Тому розбіжності між зрізами можуть бути наслідком правок у файлі, а не змін у DREAM. Перевіряйте їх за карткою проєкту в DREAM.
        </p>
      )}

      <div className="kpis">
        <div className="kpi kpi-lead">
          <span className="kpi-l">Зміна суми включеного портфеля</span>
          <span className="kpi-v">{c.budgetDelta === 0 ? "0 грн" : signed(c.budgetDelta, short)}</span>
          <span className="kpi-s mono">{uah(c.budgetDelta + 0)} · було {short(c.prev.included.reduce((a, p) => a + (p.budget ?? 0), 0))}, стало {short(c.cur.included.reduce((a, p) => a + (p.budget ?? 0), 0))}</span>
        </div>
        {tiles.slice(0, 4).map(([l, v]) => <div className="kpi" key={l}><span className="kpi-l">{l}</span><span className="kpi-v">{int(v)}</span></div>)}
      </div>

      {nothing && (
        <p className="callout">
          За даними обох файлів змін у складі портфеля і в порівнюваних полях немає: ті самі {int(snap.included.length)} включених і {int(snap.excluded.length)} виключених записів, бюджети не змінилися.
        </p>
      )}

      <div className="grid">
        <section className="panel">
          <header className="panel-head"><div><h3>Склад переліків</h3></div></header>
          <h4 className="ch-h">Нові включені проєкти</h4>
          <ProjList rows={c.added} empty="Нових немає." />
          <h4 className="ch-h">Перейшли у фільтр «Виключено»</h4>
          <ProjList rows={c.movedOut} empty="Таких немає." />
          <h4 className="ch-h">Повернулися з «Виключено»</h4>
          <ProjList rows={c.returned} empty="Таких немає." />
          <h4 className="ch-h">Нові записи у «Виключено»</h4>
          <ProjList rows={c.addedExcluded} empty="Таких немає." />
          <h4 className="ch-h">Зникли з обох переліків</h4>
          <ProjList rows={c.vanished} empty="Таких немає." />
        </section>
        <section className="panel">
          <header className="panel-head"><div><h3>Галузі</h3><p className="panel-sub">Включені проєкти: кількість і сума на обидві дати</p></div></header>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Порівняння галузей">
            <table className="ptable rank" style={{ minWidth: 520 }}>
              <thead><tr><th scope="col">Галузь</th><th scope="col" className="num">{dateShort(prev.date)}</th><th scope="col" className="num">{dateShort(snap.date)}</th><th scope="col" className="num">Зміна суми</th></tr></thead>
              <tbody>
                {c.sectors.map((s) => (
                  <tr key={s.sector}>
                    <td><span className="sw" style={{ background: sectorColor(s.sector) }} />{s.sector}</td>
                    <td className="num">{int(s.countBefore)} · {short(s.budgetBefore)}</td>
                    <td className="num">{int(s.countAfter)} · {short(s.budgetAfter)}</td>
                    <td className="num">{s.budgetAfter === s.budgetBefore ? "0" : signed(s.budgetAfter - s.budgetBefore, short)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="panel">
        <header className="panel-head"><div><h3>Зміни змісту</h3><p className="panel-sub">Назва, галузь, підсектор, ініціатор, бюджет, вартість активного рішення, стадія — у записах, присутніх в обох зрізах</p></div></header>
        {!budgetChanges.length && !otherChanges.length ? <p className="muted ch-none">У жодному з {int(snap.included.length + snap.excluded.length)} записів ці поля не змінилися.</p> : (
          <ChangeTable rows={[...budgetChanges.sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0)), ...otherChanges]} />
        )}
        <p className="panel-sub" style={{ marginTop: 12 }}>
          Дата оновлення запису:{" "}
          {c.updateDates.comparable
            ? `змінилася в ${c.updateDates.changed.length} ${plural(c.updateDates.changed.length, "записі", "записах", "записах")}.`
            : `порівняти за даними файлів неможливо — у зрізі ${dateShort(prev.date)} цієї колонки немає або вона недостовірна (див. «Про дані»).`}
        </p>
      </section>

      <section className="panel">
        <header className="panel-head"><div><h3>Прив’язка до громад і територій</h3>
          <p className="panel-sub">{geoChanges.length ? `${int(geoProjects)} ${plural(geoProjects, "запис", "записи", "записів")}: громада змінилася в ${int(geoChanges.filter((x) => x.key === "communityRaw").length)}, територія — в ${int(geoChanges.filter((x) => x.key === "territory").length)}.` : "Без змін."} Показано значення колонок так, як вони записані у файлах.</p></div></header>
        {geoChanges.length > 0 && (
          <details className="ch-details">
            <summary>Показати всі {int(geoChanges.length)} змін</summary>
            <ChangeTable rows={geoChanges} />
          </details>
        )}
      </section>

      {log.length > 0 && (
        <section className="panel">
          <header className="panel-head">
            <div>
              <h3>Журнал змін за даними файлу {snap.sourceFile}</h3>
              <p className="panel-sub">Це записи укладача файлу моніторингу, а не розрахунок сайту. Показано як є: {int(log.length)} {plural(log.length, "запис", "записи", "записів")}.</p>
            </div>
          </header>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Журнал змін">
            <table className="ptable" style={{ minWidth: 900 }}>
              <thead><tr><th scope="col">Проєкт</th><th scope="col">Тип події</th><th scope="col">Поле</th><th scope="col">Нове значення</th><th scope="col">Дата за джерелом</th><th scope="col">Примітка</th></tr></thead>
              <tbody>
                {log.map((r, k) => {
                  const code = r["Код DREAM"];
                  return (
                    <tr key={k}>
                      <td className="c-name">{code ? <a href={projectHash(code)} onClick={(e) => { e.preventDefault(); openProject(code); }}>{r["Назва проєкту"] ?? code}</a> : r["Назва проєкту"]}<div className="mono muted">{code}</div></td>
                      <td>{r["Тип події"] ?? "—"}</td>
                      <td>{r["Змінене поле"] ?? "—"}</td>
                      <td>{r["Поточне значення"] ?? "—"}</td>
                      <td>{r["Дата зміни за джерелом"] ?? "—"}</td>
                      <td className="ch-note">{r["Підтвердження або примітка"] ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <Journal />
      <p className="foot-note">Зрізи: {dateUk(prev.date)} ({prev.sourceFile}) і {dateUk(snap.date)} ({snap.sourceFile}).</p>
    </>
  );
}

function ChangeTable({ rows }: { rows: FieldChange[] }) {
  const { openProject } = useApp();
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Зміни полів">
      <table className="ptable" style={{ minWidth: 860 }}>
        <thead><tr><th scope="col">Проєкт</th><th scope="col">Поле</th><th scope="col">Було</th><th scope="col">Стало</th><th scope="col" className="num">Різниця</th></tr></thead>
        <tbody>
          {rows.map((x, k) => (
            <tr key={x.code + x.field + k}>
              <td className="c-name"><a href={projectHash(x.code)} onClick={(e) => { e.preventDefault(); openProject(x.code); }}>{x.name}</a><div className="mono muted">{x.code}</div></td>
              <td>{x.field}</td>
              <td>{typeof x.before === "number" ? uah(x.before) : x.before ?? "немає даних"}</td>
              <td>{typeof x.after === "number" ? uah(x.after) : x.after ?? "немає даних"}</td>
              <td className="num">{x.delta != null ? signed(x.delta, uah) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Журнал змін за всі зрізи й перевірки API (public/data/changelog.json). */
function Journal() {
  const { openProject } = useApp();
  const [kind, setKind] = useState("");
  const [src, setSrc] = useState("");
  const all = META.changelog;
  const sources = Array.from(new Set(all.map((e) => e.source)));
  const rows = all.filter((e) => (!kind || e.kind === kind) && (!src || e.source === src)).slice().reverse();
  return (
    <section className="panel">
      <header className="panel-head"><div><h3>Журнал змін</h3>
        <p className="panel-sub">Усі зафіксовані зміни за кодами DREAM: нові й вилучені проєкти, бюджети, стадії, статуси й терміни. Записи лише додаються.</p></div></header>
      {!all.length ? <p className="muted ch-none">Журнал поки порожній: змін між зрізами ще не зафіксовано. Записи з’являтимуться після кожного оновлення, у якому щось змінилося.</p> : (
        <>
          <div className="journal-tools">
            <label className="fld" htmlFor="j-kind"><span>Подія</span>
              <select id="j-kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Усі</option>{Object.entries(KIND_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="fld" htmlFor="j-src"><span>Джерело</span>
              <select id="j-src" value={src} onChange={(e) => setSrc(e.target.value)}><option value="">Усі</option>{sources.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <a className="btn" href={dataUrl("csv/changelog.csv")} download>Завантажити журнал (CSV)</a>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Журнал змін">
            <table className="ptable" style={{ minWidth: 900 }}>
              <thead><tr><th scope="col">Дата</th><th scope="col">Проєкт</th><th scope="col">Подія</th><th scope="col">Поле</th><th scope="col">Було</th><th scope="col">Стало</th><th scope="col">Джерело</th></tr></thead>
              <tbody>
                {rows.slice(0, 500).map((e, i) => (
                  <tr key={i}>
                    <td className="mono">{dateShort(e.date)}</td>
                    <td className="c-name"><a href={projectHash(e.code)} onClick={(ev) => { ev.preventDefault(); openProject(e.code); }}>{e.name || e.code}</a><div className="mono muted">{e.code}</div></td>
                    <td><span className="kind-tag">{KIND_TEXT[e.kind]}</span></td>
                    <td>{e.fieldLabel || "—"}</td>
                    <td>{fmtVal(e.before)}</td>
                    <td>{fmtVal(e.after)}</td>
                    <td className="muted">{e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 500 && <p className="panel-sub">Показано 500 останніх записів із {rows.length}; повний журнал — у CSV.</p>}
        </>
      )}
    </section>
  );
}
