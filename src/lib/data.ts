import { Filters, Project, Snapshot, CommunityStatus, EMPTY_FILTERS, View } from "./types";
import { BUDGET_EDGES, UNDETERMINED_LABEL, MULTIPLE_PREFIX } from "../config/sectors";
import { AMBIGUOUS_NAMES, HROMADA_BY_ID, DISTRICTS, linkProject, projectDistricts } from "./geo";

export function communityKey(p: Project): string {
  if (p.communityStatus === "single" && p.community) {
    // дві громади з однаковою назвою (Калинівська) не зливаються: додаємо район
    const n = /громада$/i.test(p.community) ? p.community : p.community + " громада";
    if (AMBIGUOUS_NAMES.has(n.toLowerCase())) {
      const l = linkProject(p);
      const h = l.kind === "hromada" ? HROMADA_BY_ID.get(l.ids[0]) : null;
      return h ? `${n} (${h.district})` : `${n} (район не визначено)`;
    }
    return /громада$/i.test(p.community) ? p.community : p.community + " громада";
  }
  if (p.communityStatus === "multiple") return `${MULTIPLE_PREFIX} (${p.communities.length})`;
  return UNDETERMINED_LABEL;
}

/** Довідники значень знімка — основа для фільтрів і для кодування посилань. */
export interface Dicts {
  sector: string[];
  subsector: string[];
  community: string[];
  initiator: string[];
  stage: string[];
  subsectorsBySector: Record<string, string[]>;
}
const uniqSorted = (xs: (string | null)[]) =>
  Array.from(new Set(xs.filter((x): x is string => !!x))).sort((a, b) => a.localeCompare(b, "uk"));

export function buildDicts(s: Snapshot): Dicts {
  const all = [...s.included, ...s.excluded];
  const bySector: Record<string, Set<string>> = {};
  all.forEach((p) => {
    if (p.sector && p.subsector) (bySector[p.sector] ||= new Set()).add(p.subsector);
  });
  const subsectorsBySector: Record<string, string[]> = {};
  Object.entries(bySector).forEach(([k, v]) => (subsectorsBySector[k] = uniqSorted([...v])));
  return {
    sector: uniqSorted(all.map((p) => p.sector)),
    subsector: uniqSorted(all.map((p) => p.subsector)),
    community: uniqSorted(all.map(communityKey)),
    initiator: uniqSorted(all.map((p) => p.initiator)),
    stage: uniqSorted(all.map((p) => p.stage)),
    subsectorsBySector,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[’'ʼ`]/g, "'");

export function applyFilters(rows: Project[], f: Filters): Project[] {
  const q = norm(f.q.trim());
  const lo = f.bmin != null ? BUDGET_EDGES[f.bmin] : null;
  const hi = f.bmax != null ? BUDGET_EDGES[f.bmax] : null;
  return rows.filter((p) => {
    if (f.sector && p.sector !== f.sector) return false;
    if (f.subsector && p.subsector !== f.subsector) return false;
    if (f.community && communityKey(p) !== f.community) return false;
    if (f.initiator && p.initiator !== f.initiator) return false;
    if (f.stage && p.stage !== f.stage) return false;
    if (f.geo && p.communityStatus !== f.geo) return false;
    if (f.district && !projectDistricts(p).includes(f.district)) return false;
    if (lo != null || hi != null) {
      if (p.budget == null) return false; // невідомий бюджет не потрапляє в діапазон
      if (lo != null && p.budget < lo) return false;
      if (hi != null && hi !== Infinity && p.budget >= hi) return false;
    }
    if (q) {
      const hay = norm([p.name, p.code, p.communityRaw, p.initiator, p.territory].join(" "));
      // «Ірпінь» знаходить і «Ірпінська громада»: для довгих слів допускаємо інше закінчення
      if (!q.split(/\s+/).every((w) => hay.includes(w) || (w.length >= 5 && hay.includes(w.slice(0, -1))))) return false;
    }
    return true;
  });
}

export interface Group {
  key: string;
  count: number;
  budget: number; // сума відомих бюджетів
  known: number; // записів з відомим бюджетом
  rows: Project[];
}
export function groupBy(rows: Project[], key: (p: Project) => string | null): Group[] {
  const m = new Map<string, Group>();
  rows.forEach((p) => {
    const k = key(p) ?? "Не вказано";
    let g = m.get(k);
    if (!g) m.set(k, (g = { key: k, count: 0, budget: 0, known: 0, rows: [] }));
    g.count++;
    g.rows.push(p);
    if (p.budget != null) {
      g.budget += p.budget;
      g.known++;
    }
  });
  return [...m.values()];
}
export const sumBudget = (rows: Project[]) => rows.reduce((a, p) => a + (p.budget ?? 0), 0);
export const knownBudgets = (rows: Project[]) => rows.map((p) => p.budget).filter((b): b is number => b != null);
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function topByBudget(rows: Project[], n = 10): Project[] {
  return rows
    .filter((p) => p.budget != null)
    .sort((a, b) => b.budget! - a.budget! || a.code.localeCompare(b.code))
    .slice(0, n);
}

/* ───────── Маршрутизація ─────────
   Хеш складається лише з латиниці, цифр і дефісів, щоб посилання
   переживали будь-яке середовище: #projects-s3-c12-qd0bed0b5
   s=галузь u=підсектор c=громада i=ініціатор t=стадія g=наявність громади
   b<min>x<max>=бюджет q<hex utf-8>=пошук d<yyyymmdd>=дата зрізу; #p-<код DREAM> — картка. */
const VIEWS: View[] = ["overview", "sectors", "hromady", "projects", "excluded", "changes", "about"];
const GEO: CommunityStatus[] = ["single", "multiple", "undetermined"];

const toHex = (s: string) => Array.from(new TextEncoder().encode(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => {
  try {
    const bytes = new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
};

export interface Route {
  view: View;
  filters: Filters;
  code?: string;
  date?: string;
}

export function parseHash(hash: string, d: Dicts): Route {
  const h = hash.replace(/^#/, "");
  const pm = h.match(/^p-(.+)$/);
  if (pm) return { view: "project", filters: { ...EMPTY_FILTERS }, code: pm[1] };
  const [v0, ...tokens] = h.split("-");
  const v = v0 === "communities" ? "hromady" : v0; // старі посилання на розділ «Громади»
  const view = (VIEWS as string[]).includes(v) ? (v as View) : "overview";
  const f: Filters = { ...EMPTY_FILTERS };
  let date: string | undefined;
  const pick = (list: string[], t: string) => {
    const i = parseInt(t, 10);
    return Number.isFinite(i) && list[i] != null ? list[i] : null;
  };
  for (const t of tokens) {
    const k = t[0], rest = t.slice(1);
    if (k === "s") f.sector = pick(d.sector, rest);
    else if (k === "u") f.subsector = pick(d.subsector, rest);
    else if (k === "c") f.community = pick(d.community, rest);
    else if (k === "i") f.initiator = pick(d.initiator, rest);
    else if (k === "t") f.stage = pick(d.stage, rest);
    else if (k === "g") f.geo = GEO[parseInt(rest, 10)] ?? null;
    else if (k === "q") f.q = fromHex(rest);
    else if (k === "r") f.district = DISTRICTS[parseInt(rest, 10)]?.id ?? null;
    else if (k === "m" && /^[a-z]+$/.test(rest)) f.metric = rest;
    else if (k === "v" && /^\d{8}$/.test(rest)) f.cmp = `${rest.slice(0, 4)}-${rest.slice(4, 6)}-${rest.slice(6)}`;
    else if (k === "d" && /^\d{8}$/.test(rest)) date = `${rest.slice(0, 4)}-${rest.slice(4, 6)}-${rest.slice(6)}`;
    else if (k === "b") {
      const [a, b] = rest.split("x");
      f.bmin = a ? parseInt(a, 10) : null;
      f.bmax = b ? parseInt(b, 10) : null;
    }
  }
  return { view, filters: f, date };
}

export function buildHash(view: View, f: Filters, d: Dicts, date?: string): string {
  const t: string[] = [view];
  const idx = (list: string[], v: string | null, k: string) => {
    if (v == null) return;
    const i = list.indexOf(v);
    if (i >= 0) t.push(k + i);
  };
  if (date) t.push("d" + date.replace(/-/g, ""));
  idx(d.sector, f.sector, "s");
  idx(d.subsector, f.subsector, "u");
  idx(d.community, f.community, "c");
  idx(d.initiator, f.initiator, "i");
  idx(d.stage, f.stage, "t");
  if (f.geo) t.push("g" + GEO.indexOf(f.geo));
  if (f.bmin != null || f.bmax != null) t.push(`b${f.bmin ?? ""}x${f.bmax ?? ""}`);
  if (f.district) {
    const i = DISTRICTS.findIndex((x) => x.id === f.district);
    if (i >= 0) t.push("r" + i);
  }
  if (f.metric && view === "hromady") t.push("m" + f.metric);
  if (f.cmp && view === "hromady") t.push("v" + f.cmp.replace(/-/g, ""));
  if (f.q.trim()) t.push("q" + toHex(f.q.trim()));
  const s = t.join("-");
  return s === "overview" ? "" : "#" + s;
}

export const projectHash = (code: string) => "#p-" + code;

export function activeFilterCount(f: Filters): number {
  return (
    (f.q.trim() ? 1 : 0) + (f.sector ? 1 : 0) + (f.subsector ? 1 : 0) + (f.community ? 1 : 0) +
    (f.initiator ? 1 : 0) + (f.stage ? 1 : 0) + (f.geo ? 1 : 0) + (f.district ? 1 : 0) + (f.bmin != null || f.bmax != null ? 1 : 0)
  );
}
