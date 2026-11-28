import React, { useEffect, useMemo, useState } from "react";
import { Project } from "../lib/types";
import { communityKey, projectHash } from "../lib/data";
import { int, shortInitiator, uah } from "../lib/format";
import { sectorColor } from "../config/sectors";
import { saveCSV, toCSV } from "../lib/csv";
import { useApp } from "../state";
import { Empty } from "./Charts";

type Key = "name" | "sector" | "subsector" | "community" | "initiator" | "budget" | "activeCost" | "stage" | "code";
const COLS: { key: Key; label: string; num?: boolean; get: (p: Project) => string | number | null }[] = [
  { key: "name", label: "Назва проєкту", get: (p) => p.name },
  { key: "sector", label: "Галузь", get: (p) => p.sector },
  { key: "subsector", label: "Підсектор", get: (p) => p.subsector },
  { key: "community", label: "Громада", get: (p) => communityKey(p) },
  { key: "initiator", label: "Ініціатор", get: (p) => shortInitiator(p.initiator) },
  { key: "budget", label: "Бюджет, грн", num: true, get: (p) => p.budget },
  { key: "activeCost", label: "Вартість активного рішення, грн", num: true, get: (p) => p.activeCost },
  { key: "stage", label: "Стадія підготовки", get: (p) => p.stage },
  { key: "code", label: "Код DREAM", get: (p) => p.code },
];
const PAGE = 25;

export function ProjectTable({ rows, csvName, id = "tbl" }: { rows: Project[]; csvName: string; id?: string }) {
  const { openProject } = useApp();
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "budget", dir: -1 });
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState("");
  useEffect(() => setPage(0), [rows]);

  const sorted = useMemo(() => {
    const col = COLS.find((c) => c.key === sort.key)!;
    return [...rows].sort((a, b) => {
      const va = col.get(a), vb = col.get(b);
      // відсутні значення завжди внизу, незалежно від напряму
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const c = col.num ? (va as number) - (vb as number) : String(va).localeCompare(String(vb), "uk");
      return c * sort.dir || a.code.localeCompare(b.code);
    });
  }, [rows, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const slice = sorted.slice(page * PAGE, page * PAGE + PAGE);

  const click = (k: Key) => setSort((s) => (s.key === k ? { key: k, dir: (s.dir * -1) as 1 | -1 } : { key: k, dir: COLS.find((c) => c.key === k)!.num ? -1 : 1 }));

  return (
    <div className="table-block">
      <div className="table-tools">
        <p className="muted">{int(rows.length)} записів · сторінка {page + 1} з {pages}</p>
        <button type="button" className="btn" disabled={!rows.length}
          onClick={async () => setMsg(await saveCSV(csvName, toCSV(sorted)))}>
          Завантажити CSV ({int(rows.length)})
        </button>
        {msg && <span className="muted" role="status">{msg}</span>}
      </div>
      {!rows.length ? <Empty /> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Таблиця проєктів">
          <table className="ptable" id={id}>
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th key={c.key} scope="col" className={c.num ? "num" : undefined}
                    aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                    <button type="button" onClick={() => click(c.key)}>
                      {c.label}<span className="sort-ind" aria-hidden="true">{sort.key === c.key ? (sort.dir === 1 ? "↑" : "↓") : "↕"}</span>
                    </button>
                  </th>
                ))}
                <th scope="col">Картка DREAM</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((p) => (
                <tr key={p.code}>
                  <td className="c-name">
                    <a href={projectHash(p.code)} onClick={(e) => { e.preventDefault(); openProject(p.code); }}>{p.name}</a>
                  </td>
                  <td><span className="sw" style={{ background: sectorColor(p.sector) }} />{p.sector ?? "—"}</td>
                  <td>{p.subsector ?? "—"}</td>
                  <td className={p.communityStatus !== "single" ? "muted" : undefined}>{communityKey(p)}</td>
                  <td>{shortInitiator(p.initiator)}</td>
                  <td className="num">{p.budget == null ? <span className="muted">немає даних</span> : uah(p.budget)}</td>
                  <td className="num">{p.activeCost == null ? <span className="muted">немає даних</span> : uah(p.activeCost)}</td>
                  <td>{p.stage ?? "—"}</td>
                  <td className="mono">{p.code}</td>
                  <td>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">Відкрити ↗</a> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label="Сторінки таблиці">
          <button type="button" className="btn btn-ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>← Попередня</button>
          <span>{page + 1} / {pages}</span>
          <button type="button" className="btn btn-ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Наступна →</button>
        </nav>
      )}
    </div>
  );
}
