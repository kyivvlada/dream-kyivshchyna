import { geoArea } from "d3-geo";
import { Project } from "./types";

export interface Hromada {
  id: string;
  name: string;
  district: string;
  districtId: string;
  center: string | null;
  type: string | null;
  population: number | null;
  square: number | null;
  geometry: any;
}
export interface GeoData {
  source: { boundaries: string; boundariesUrl: string; license: string; repo: string; repoCommit: string; codifier: string; builtAt: string; simplification: string; notes: string[] };
  context: { id: string; name: string; geometry: any }[];
  districts: { id: string; name: string; geometry: any }[];
  hromadas: Hromada[];
  settlements: Record<string, string[]>;
}
/* Геодані завантажуються з public/data/geo/kyiv-oblast.json під час старту (див. src/lib/load.ts)
   і встановлюються сюди через initGeo(). Експорти — «живі»: модулі бачать значення після ініціалізації. */
export let GEO: GeoData = { source: {} as any, context: [], districts: [], hromadas: [], settlements: {} };
export let HROMADA_BY_ID = new Map<string, Hromada>();
export let DISTRICTS: GeoData["districts"] = [];
let BY_NAME = new Map<string, Hromada[]>();
/** Назви, що повторюються в області (дві Калинівські громади). */
export let AMBIGUOUS_NAMES = new Set<string>();

/** d3-geo трактує полігон із «неправильним» напрямом обходу як усю сферу без нього.
 *  У джерелі так записано, зокрема, контур Києва. Якщо площа фігури більша за півсфери — розвертаємо кільця. */
function fixWinding(g: any) {
  if (!g || geoArea(g) <= 2 * Math.PI) return g;
  const rev = (poly: number[][][]) => poly.map((ring) => [...ring].reverse());
  return g.type === "Polygon" ? { ...g, coordinates: rev(g.coordinates) } : { ...g, coordinates: g.coordinates.map(rev) };
}

export function initGeo(raw: GeoData) {
  [...raw.context, ...raw.districts, ...raw.hromadas].forEach((f) => (f.geometry = fixWinding(f.geometry)));
  GEO = raw;
  HROMADA_BY_ID = new Map(raw.hromadas.map((h) => [h.id, h]));
  DISTRICTS = [...raw.districts].sort((a, b) => a.name.localeCompare(b.name, "uk"));
  BY_NAME = new Map();
  raw.hromadas.forEach((h) => {
    const k = h.name.toLowerCase();
    if (!BY_NAME.has(k)) BY_NAME.set(k, []);
    BY_NAME.get(k)!.push(h);
  });
  AMBIGUOUS_NAMES = new Set([...BY_NAME].filter(([, v]) => v.length > 1).map(([k]) => k));
}

/** Де проєкт на карті. */
export type LinkKind =
  | "hromada" // одна громада області
  | "multi" // кілька громад (міжмуніципальний)
  | "district" // відомий лише район(и)
  | "oblast" // обласний рівень: територія — Київська область
  | "kyiv" // м. Київ, поза громадами області
  | "unlinked"; // не вдалося однозначно прив'язати

export interface Link {
  kind: LinkKind;
  ids: string[]; // КАТОТТГ громад
  districtIds: string[];
  method: string; // як прив'язано — людською мовою
  inferred: boolean; // true — громаду у файлі не вказано, сайт визначив її за населеним пунктом
  reason?: string; // для unlinked
}

const norm = (s: string) => s.toLowerCase().replace(/[’'ʼ`]/g, "'").replace(/\s+/g, " ").trim();
const withSuffix = (n: string) => (/громада$/i.test(n.trim()) ? n.trim() : n.trim() + " громада");
const stem = (district: string) => norm(district).replace(/ий район$/, ""); // «броварськ»

function districtsMentioned(text: string): string[] {
  const t = norm(text);
  return DISTRICTS.filter((d) => {
    const s = stem(d.name);
    return new RegExp(s + "(ий|ого|ому|им)(?![а-яіїєґ'])").test(t) && /район/.test(t); // \\b не працює з кирилицею
  }).map((d) => d.id);
}

function resolveName(name: string, p: Project): { ids: string[]; method: string } | { reason: string } {
  const cands = BY_NAME.get(norm(withSuffix(name))) || [];
  if (cands.length === 1) return { ids: [cands[0].id], method: "назва громади у файлі" };
  if (!cands.length) return { reason: `громаду «${name}» не знайдено в довіднику меж` };
  // однакові назви: спершу населений пункт із колонки «Територія», потім район у назві проєкту
  const terr = (p.territory || "").split(/[;,]/)[0].trim();
  const bySettlement = (GEO.settlements[terr] || []).filter((id) => cands.some((c) => c.id === id));
  if (bySettlement.length === 1) return { ids: bySettlement, method: `назва громади + населений пункт «${terr}» за КАТОТТГ` };
  const ds = districtsMentioned(p.name);
  const byDistrict = cands.filter((c) => ds.includes(c.districtId));
  if (byDistrict.length === 1) return { ids: [byDistrict[0].id], method: `назва громади + ${byDistrict[0].district} у назві проєкту` };
  return { reason: `в області ${cands.length} громади з назвою «${withSuffix(name)}», і з даних запису не видно, котра` };
}

const cache = new WeakMap<Project, Link>();
export function linkProject(p: Project): Link {
  const hit = cache.get(p);
  if (hit) return hit;
  let l: Link;
  if (p.communityStatus === "single" && p.community) {
    const r = resolveName(p.community, p);
    l = "ids" in r
      ? { kind: "hromada", ids: r.ids, districtIds: [HROMADA_BY_ID.get(r.ids[0])!.districtId], method: r.method, inferred: false }
      : { kind: "unlinked", ids: [], districtIds: [], method: "—", inferred: false, reason: r.reason };
  } else if (p.communityStatus === "multiple") {
    const ids: string[] = [], bad: string[] = [];
    p.communities.forEach((c) => {
      const r = resolveName(c, p);
      if ("ids" in r) ids.push(...r.ids);
      else bad.push(c);
    });
    const districtIds = Array.from(new Set(ids.map((id) => HROMADA_BY_ID.get(id)!.districtId)));
    l = bad.length
      ? { kind: "unlinked", ids, districtIds, method: "—", inferred: false, reason: `не зіставлено: ${bad.join(", ")}` }
      : { kind: "multi", ids, districtIds, method: `${ids.length} громад у файлі`, inferred: false };
  } else {
    const terr = (p.territory || "").trim();
    const first = terr.split(/[;,]/)[0].trim();
    const st = GEO.settlements[first];
    if (first && st && st.length === 1 && !/^київська$/i.test(first)) {
      l = { kind: "hromada", ids: st, districtIds: [HROMADA_BY_ID.get(st[0])!.districtId], method: `громаду у файлі не вказано; визначено за населеним пунктом «${first}» (КАТОТТГ)`, inferred: true };
    } else if (/^київ$/i.test(first)) {
      l = { kind: "kyiv", ids: [], districtIds: [], method: "територія у файлі — м. Київ", inferred: false };
    } else if (/^київська/i.test(first) && /район/i.test(terr)) {
      const ds = districtsMentioned(terr);
      l = ds.length
        ? { kind: "district", ids: [], districtIds: ds, method: `територія у файлі: «${terr}»`, inferred: false }
        : { kind: "unlinked", ids: [], districtIds: [], method: "—", inferred: false, reason: `район у «${terr}» не розпізнано` };
    } else if (/^київська$/i.test(first)) {
      l = { kind: "oblast", ids: [], districtIds: [], method: "територія у файлі — Київська область", inferred: false };
    } else {
      l = { kind: "unlinked", ids: [], districtIds: [], method: "—", inferred: false, reason: terr ? `за територією «${terr}» громаду однозначно не визначено` : "ні громади, ні території у файлі" };
    }
  }
  cache.set(p, l);
  return l;
}

export const KIND_LABEL: Record<LinkKind, string> = {
  hromada: "Громада області",
  multi: "Міжмуніципальні (кілька громад)",
  district: "Відомий лише район",
  oblast: "Обласний рівень",
  kyiv: "м. Київ",
  unlinked: "Не вдалося однозначно прив’язати",
};

/** Район(и) проєкту для фільтра «Район». */
export const projectDistricts = (p: Project) => linkProject(p).districtIds;

/** Підпис громади з районом там, де назва в області повторюється. */
export function hromadaLabel(h: Hromada) {
  return AMBIGUOUS_NAMES.has(h.name.toLowerCase()) ? `${h.name} (${h.district})` : h.name;
}
