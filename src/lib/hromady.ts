import { Project, Snapshot } from "./types";
import { GEO, HROMADA_BY_ID, Hromada, linkProject, LinkKind, DISTRICTS } from "./geo";
import { COMPARED_FIELDS, GEO_KEYS } from "./compare";

export type MetricId = "count" | "budget" | "funded" | "need" | "new" | "changed" | "delta";
export interface MetricDef {
  id: MetricId;
  label: string;
  unit: "count" | "uah";
  needsCompare?: boolean;
  diverging?: boolean;
  field?: "funded" | "need";
}
export const METRICS: MetricDef[] = [
  { id: "count", label: "Кількість проєктів", unit: "count" },
  { id: "budget", label: "Загальна вартість", unit: "uah" },
  { id: "funded", label: "Забезпечене фінансування", unit: "uah", field: "funded" },
  { id: "need", label: "Потреба у фінансуванні", unit: "uah", field: "need" },
  { id: "new", label: "Нові проєкти", unit: "count", needsCompare: true },
  { id: "changed", label: "Проєкти зі змінами", unit: "count", needsCompare: true },
  { id: "delta", label: "Зміна вартості", unit: "uah", needsCompare: true, diverging: true },
];

/** Чи є показник у даних. Повертає причину, якщо немає. */
export function metricAvailability(m: MetricDef, cur: Snapshot, prev: Snapshot | null): string | null {
  if (m.needsCompare && !prev) return "Потрібні щонайменше два зрізи: у сайті поки один. Показник з’явиться після імпорту наступного файлу.";
  if (m.field && !cur.included.some((p) => p[m.field!] != null))
    return `У файлі DREAM немає колонки «${m.field === "funded" ? "Забезпечене фінансування, грн" : "Потреба у фінансуванні, грн"}». Показник з’явиться, щойно вона буде в імпортованому файлі.`;
  return null;
}

export interface HStat {
  h: Hromada;
  rows: Project[];
  count: number;
  budget: number;
  funded: number | null; // null — немає даних
  need: number | null;
  new: number | null; // null — немає попереднього зрізу
  changed: number | null;
  delta: number | null;
  prevBudget: number | null;
  multi: Project[]; // міжмуніципальні проєкти за участю громади (не додаються до сум)
}

const CONTENT_FIELDS = COMPARED_FIELDS.filter(([k]) => !GEO_KEYS.includes(k));

const sumOrNull = (rows: Project[], f: "funded" | "need") => {
  const v = rows.map((p) => p[f]).filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};

/** Показники всіх громад області. rows і prevRows уже пропущено через фільтри. */
export function hromadaStats(rows: Project[], prevRows: Project[] | null): Map<string, HStat> {
  const by = new Map<string, Project[]>();
  const multi = new Map<string, Project[]>();
  rows.forEach((p) => {
    const l = linkProject(p);
    if (l.kind === "hromada") {
      const id = l.ids[0];
      if (!by.has(id)) by.set(id, []);
      by.get(id)!.push(p);
    } else if (l.kind === "multi") {
      l.ids.forEach((id) => {
        if (!multi.has(id)) multi.set(id, []);
        multi.get(id)!.push(p);
      });
    }
  });
  const prevBy = new Map<string, Map<string, Project>>();
  prevRows?.forEach((p) => {
    const l = linkProject(p);
    if (l.kind !== "hromada") return;
    if (!prevBy.has(l.ids[0])) prevBy.set(l.ids[0], new Map());
    prevBy.get(l.ids[0])!.set(p.code, p);
  });
  const prevAll = prevRows ? new Map(prevRows.map((p) => [p.code, p])) : null;
  const out = new Map<string, HStat>();
  GEO.hromadas.forEach((h) => {
    const rs = by.get(h.id) || [];
    const budget = rs.reduce((a, p) => a + (p.budget ?? 0), 0);
    let nw: number | null = null, ch: number | null = null, delta: number | null = null, prevBudget: number | null = null;
    if (prevAll) {
      const pm = prevBy.get(h.id) || new Map<string, Project>();
      nw = rs.filter((p) => !prevAll.has(p.code)).length;
      ch = rs.filter((p) => {
        const q = prevAll.get(p.code);
        return q && CONTENT_FIELDS.some(([k]) => (q[k] ?? null) !== (p[k] ?? null));
      }).length;
      prevBudget = [...pm.values()].reduce((a, p) => a + (p.budget ?? 0), 0);
      delta = budget - prevBudget;
    }
    out.set(h.id, {
      h, rows: rs, count: rs.length, budget,
      funded: sumOrNull(rs, "funded"), need: sumOrNull(rs, "need"),
      new: nw, changed: ch, delta, prevBudget,
      multi: multi.get(h.id) || [],
    });
  });
  return out;
}

export function metricValue(s: HStat, m: MetricId): number | null {
  switch (m) {
    case "count": return s.count;
    case "budget": return s.budget;
    case "funded": return s.funded;
    case "need": return s.need;
    case "new": return s.new;
    case "changed": return s.changed;
    case "delta": return s.delta;
  }
}

/** Проєкти поза картою громад, за категоріями. */
export function offMap(rows: Project[]) {
  const g: Record<LinkKind, Project[]> = { hromada: [], multi: [], district: [], oblast: [], kyiv: [], unlinked: [] };
  rows.forEach((p) => g[linkProject(p).kind].push(p));
  return g;
}

/** Розподіл за районами без подвійного врахування. */
export function districtBreakdown(rows: Project[]) {
  const acc = new Map<string, { key: string; label: string; count: number; budget: number; special?: boolean }>();
  const add = (key: string, label: string, p: Project, special = false) => {
    if (!acc.has(key)) acc.set(key, { key, label, count: 0, budget: 0, special });
    const a = acc.get(key)!;
    a.count++;
    a.budget += p.budget ?? 0;
  };
  rows.forEach((p) => {
    const l = linkProject(p);
    if ((l.kind === "hromada" || l.kind === "multi" || l.kind === "district") && l.districtIds.length === 1) {
      const d = DISTRICTS.find((x) => x.id === l.districtIds[0])!;
      add(d.id, d.name, p);
    } else if (l.districtIds.length > 1) add("many", "Кілька районів", p, true);
    else if (l.kind === "oblast") add("oblast", "Обласний рівень", p, true);
    else if (l.kind === "kyiv") add("kyiv", "м. Київ", p, true);
    else add("unlinked", "Не прив’язано", p, true);
  });
  return [...acc.values()];
}

/** «Гарні» межі класів для хороплета. */
export function niceBreaks(values: number[], k = 5, integer = false): number[] {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (!v.length) return [];
  const qs: number[] = [];
  for (let i = 1; i < k; i++) qs.push(v[Math.min(v.length - 1, Math.floor((i * v.length) / k))]);
  const nice = (x: number) => {
    if (integer) return Math.max(1, Math.round(x));
    const e = Math.pow(10, Math.floor(Math.log10(x)) - 1);
    return Math.round(x / e) * e;
  };
  return Array.from(new Set(qs.map(nice))).sort((a, b) => a - b);
}

export const hromadaById = (id: string | null) => (id ? HROMADA_BY_ID.get(id) ?? null : null);
