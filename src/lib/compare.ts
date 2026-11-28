import { Project, Snapshot } from "./types";
import { groupBy, sumBudget } from "./data";

/** Поля, які порівнюються між зрізами. Дата оновлення — окремо, лише якщо обидві дати достовірні. */
export const COMPARED_FIELDS: [keyof Project, string][] = [
  ["name", "Назва"],
  ["sector", "Галузь"],
  ["subsector", "Підсектор"],
  ["communityRaw", "Громада"],
  ["territory", "Територія"],
  ["initiator", "Ініціатор"],
  ["budget", "Бюджет проєкту"],
  ["activeCost", "Вартість активного рішення"],
  ["stage", "Стадія підготовки"],
];

/** Поля прив'язки до місця: зміни в них показуються окремо від змін змісту. */
export const GEO_KEYS: (keyof Project)[] = ["communityRaw", "territory"];

export interface FieldChange {
  code: string;
  name: string;
  field: string;
  key: keyof Project;
  before: string | number | null;
  after: string | number | null;
  delta?: number;
}

export interface Comparison {
  prev: Snapshot;
  cur: Snapshot;
  days: number;
  added: Project[]; // нові серед включених (не було в жодному переліку)
  returned: Project[]; // були у «Виключено», стали включеними
  movedOut: Project[]; // були включені, тепер у «Виключено»
  vanished: Project[]; // були в попередньому зрізі, зникли з обох переліків
  addedExcluded: Project[]; // нові записи у «Виключено», яких не було раніше
  changes: FieldChange[]; // зміни полів у записах, присутніх в обох зрізах
  budgetDelta: number; // зміна суми включеного портфеля
  updateDates: { comparable: boolean; changed: { code: string; name: string; before: string | null; after: string | null }[] };
  sectors: { sector: string; countBefore: number; countAfter: number; budgetBefore: number; budgetAfter: number }[];
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export function compare(prev: Snapshot, cur: Snapshot): Comparison {
  const index = (s: Snapshot) => {
    const m = new Map<string, { p: Project; inc: boolean }>();
    s.included.forEach((p) => m.set(p.code, { p, inc: true }));
    s.excluded.forEach((p) => m.set(p.code, { p, inc: false }));
    return m;
  };
  const A = index(prev), B = index(cur);
  const added: Project[] = [], returned: Project[] = [], movedOut: Project[] = [], vanished: Project[] = [], addedExcluded: Project[] = [];
  const changes: FieldChange[] = [];
  const updChanged: Comparison["updateDates"]["changed"] = [];
  const prevDatesValid = [...A.values()].some((x) => x.p.updated);
  const curDatesValid = [...B.values()].some((x) => x.p.updated);

  B.forEach(({ p, inc }, code) => {
    const a = A.get(code);
    if (!a) (inc ? added : addedExcluded).push(p);
    else {
      if (!a.inc && inc) returned.push(p);
      if (a.inc && !inc) movedOut.push(p);
      COMPARED_FIELDS.forEach(([k, label]) => {
        const before = a.p[k] as any, after = p[k] as any;
        if ((before ?? null) !== (after ?? null)) {
          const ch: FieldChange = { code, name: p.name, field: label, key: k, before, after };
          if (typeof before === "number" && typeof after === "number") ch.delta = after - before;
          changes.push(ch);
        }
      });
      if (prevDatesValid && curDatesValid && a.p.updated !== p.updated)
        updChanged.push({ code, name: p.name, before: a.p.updated, after: p.updated });
    }
  });
  A.forEach(({ p }, code) => { if (!B.has(code)) vanished.push(p); });

  const gA = new Map(groupBy(prev.included, (p) => p.sector).map((g) => [g.key, g]));
  const gB = new Map(groupBy(cur.included, (p) => p.sector).map((g) => [g.key, g]));
  const sectors = Array.from(new Set([...gA.keys(), ...gB.keys()])).map((s) => ({
    sector: s,
    countBefore: gA.get(s)?.count ?? 0, countAfter: gB.get(s)?.count ?? 0,
    budgetBefore: gA.get(s)?.budget ?? 0, budgetAfter: gB.get(s)?.budget ?? 0,
  })).sort((x, y) => y.budgetAfter - x.budgetAfter);

  return {
    prev, cur, days: daysBetween(prev.date, cur.date),
    added, returned, movedOut, vanished, addedExcluded, changes,
    budgetDelta: sumBudget(cur.included) - sumBudget(prev.included),
    updateDates: { comparable: prevDatesValid && curDatesValid, changed: updChanged },
    sectors,
  };
}
