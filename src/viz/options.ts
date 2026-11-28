import { EMPTY_FILTERS, Filters } from "../lib/types";

/** Налаштування вбудованого компонента: оформлення, дані, інтерактивність, розміри. */
export interface VizOptions {
  theme: "auto" | "light" | "dark" | "transparent";
  title: string; // порожньо — стандартний заголовок
  showTitle: boolean;
  showSub: boolean;
  subtitle: string;
  palette: "standard" | "mono" | "grey";
  font: "brand" | "system" | "serif";
  legend: boolean;
  values: boolean; // числові підписи на графіках
  filters: boolean; // показувати панель фільтрів у вбудованому компоненті
  logo: boolean;
  source: boolean;
  date: boolean;
  mode: "dynamic" | "historical" | "compare";
  date1: string | null; // історичний зріз або перший зріз порівняння
  date2: string | null; // другий зріз порівняння
  width: string; // "100%" або число пікселів
  height: number | null; // null — автовисота (JS-варіант)
  responsive: boolean;
  ix: { tooltips: boolean; clicks: boolean; zoom: boolean; sort: boolean; search: boolean; projects: boolean; fullscreen: boolean };
  // карта
  mapScope: "oblast" | "district" | "hromada";
  labels: boolean; // назви громад
  keepZoom: boolean;
}

export const DEFAULT_OPTIONS: VizOptions = {
  theme: "auto", title: "", showTitle: true, showSub: true, subtitle: "", palette: "standard", font: "brand",
  legend: true, values: true, filters: false, logo: true, source: true, date: true,
  mode: "dynamic", date1: null, date2: null,
  width: "100%", height: null, responsive: true,
  ix: { tooltips: true, clicks: true, zoom: true, sort: true, search: true, projects: true, fullscreen: true },
  mapScope: "oblast", labels: false, keepZoom: true,
};

/** Що зберігається в постійному посиланні: ідентифікатор, фільтри (значеннями), налаштування, масштаб карти. */
export interface EmbedSpec {
  v: 1;
  id: string;
  f: Partial<Filters>; // лише непорожні фільтри, значеннями (не номерами довідників)
  o: Partial<VizOptions>; // лише відмінності від стандартних
  z?: [number, number, number]; // масштаб карти: k, x, y
}

function diff<T extends object>(a: T, base: T): Partial<T> {
  const out: any = {};
  for (const k of Object.keys(a) as (keyof T)[]) {
    const v = a[k], b = base[k];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const d = diff(v as any, b as any);
      if (Object.keys(d).length) out[k] = d;
    } else if (v !== b) out[k] = v;
  }
  return out;
}

export function compactFilters(f: Filters): Partial<Filters> {
  const out: any = {};
  (Object.keys(f) as (keyof Filters)[]).forEach((k) => {
    const v = f[k];
    if (v != null && v !== "") out[k] = v;
  });
  return out;
}

// Хеш дозволяє лише латиницю, цифри й дефіс: кодуємо JSON як base36-пари байтів (компактніше за hex для UTF-8).
const toHex = (s: string) => Array.from(new TextEncoder().encode(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16))));

export function encodeSpec(spec: EmbedSpec): string {
  return `embed-${spec.id}-o${toHex(JSON.stringify({ v: 1, f: spec.f, o: spec.o, z: spec.z }))}`;
}

export function specFromState(id: string, filters: Filters, opts: VizOptions, zoom?: [number, number, number] | null): EmbedSpec {
  const o = diff(opts, DEFAULT_OPTIONS);
  return { v: 1, id, f: compactFilters(filters), o, z: zoom && opts.keepZoom ? zoom.map((x) => Math.round(x * 100) / 100) as any : undefined };
}

export function decodeSpec(hash: string): EmbedSpec | null {
  const m = hash.replace(/^#/, "").match(/^embed-([A-Za-z0-9]+)(?:-o([0-9a-f]+))?$/);
  if (!m) return null;
  let body: any = {};
  if (m[2]) {
    try { body = JSON.parse(fromHex(m[2])); } catch { body = {}; }
  }
  return { v: 1, id: m[1], f: body.f || {}, o: body.o || {}, z: Array.isArray(body.z) ? body.z : undefined };
}

export function mergeOptions(o: Partial<VizOptions>): VizOptions {
  return { ...DEFAULT_OPTIONS, ...o, ix: { ...DEFAULT_OPTIONS.ix, ...(o.ix || {}) } };
}

export function filtersFromSpec(f: Partial<Filters>): Filters {
  return { ...EMPTY_FILTERS, ...f };
}

/* ── Адреса сайту для посилань і вбудовування ──
   Сайт працює з будь-якої адреси (GitHub Pages, власний домен): адреса береться з поточної сторінки. */
export function siteBase(): string {
  return location.origin + location.pathname;
}
export function directUrl(spec: EmbedSpec): string {
  return siteBase() + "#" + encodeSpec(spec);
}
