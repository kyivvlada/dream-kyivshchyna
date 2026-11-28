import { Snapshot } from "./types";
import { GeoData } from "./geo";

/** Файли даних лежать поруч із сайтом у теці data/ (у репозиторії — public/data/). */
export const dataUrl = (path: string) => new URL("data/" + path.replace(/^\/+/, ""), document.baseURI).toString();

export interface ManifestEntry { date: string; file: string; source: string; included: number; excluded: number; budgetIncluded?: number }
export interface Manifest { snapshots: ManifestEntry[]; geo: string; imports?: { file: string; date: string; importedAt: string }[] }
export interface UpdateStatus {
  lastSuccess?: string;
  lastAttempt?: string;
  lastResult?: "ok" | "partial" | "error";
  messages?: string[];
  api?: { checkedAt?: string; ok?: boolean; lastOk?: string | null; error?: string; matched?: number; listed?: number; base?: string } | null;
}
export interface ChangeEntry {
  date: string; prevDate: string | null; source: string; code: string; name: string | null;
  kind: "added" | "added_excluded" | "removed" | "removed_excluded" | "moved_to_excluded" | "returned" | "changed";
  field?: string; fieldLabel?: string; before?: unknown; after?: unknown; delta?: number | null;
}
export interface ApiCard {
  id: string; title: string | null; status: string | null; statusDetails: string | null; updated: string | null; created: string | null;
  periodStart: string | null; periodEnd: string | null; budgetUAH: number | null; financeUAH: number | null; katottg: string[];
}
export interface SiteMeta {
  manifest: Manifest;
  status: UpdateStatus;
  changelog: ChangeEntry[];
  api: { date?: string; checkedAt?: string; source?: string; projects: Record<string, ApiCard> } | null;
}

/** Метадані, доступні всім компонентам після старту. */
export let META: SiteMeta = { manifest: { snapshots: [], geo: "" }, status: {}, changelog: [], api: null };

async function getJson<T>(path: string, optional = false): Promise<T | null> {
  try {
    const r = await fetch(dataUrl(path), { cache: "no-cache" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } catch (e: any) {
    if (optional) return null;
    throw new Error(`Не вдалося завантажити ${path}: ${e?.message || e}`);
  }
}

export async function loadAll(onProgress?: (text: string) => void): Promise<{ snapshots: Snapshot[]; geo: GeoData }> {
  onProgress?.("Завантажуємо перелік зрізів…");
  const manifest = await getJson<Manifest>("manifest.json");
  if (!manifest || !manifest.snapshots?.length) throw new Error("У manifest.json немає жодного зрізу даних.");
  onProgress?.(`Завантажуємо ${manifest.snapshots.length} ${manifest.snapshots.length === 1 ? "зріз" : "зрізи"} і геодані…`);
  const [snaps, geo, status, changelog, api] = await Promise.all([
    Promise.all(manifest.snapshots.map((s) => getJson<Snapshot>(s.file))),
    getJson<GeoData>(manifest.geo || "geo/kyiv-oblast.json"),
    getJson<UpdateStatus>("status.json", true),
    getJson<{ entries: ChangeEntry[] }>("changelog.json", true),
    getJson<SiteMeta["api"]>("api/latest.json", true),
  ]);
  META = { manifest, status: status || {}, changelog: changelog?.entries || [], api: api && api.projects ? api : null };
  const snapshots = (snaps.filter(Boolean) as Snapshot[]).filter((s) => Array.isArray(s.included)).sort((a, b) => a.date.localeCompare(b.date));
  if (!snapshots.length) throw new Error("Файли зрізів порожні або пошкоджені.");
  return { snapshots, geo: geo! };
}

/** Людські назви кодів API (довідник специфікації DREAM-PUBLIC-API). */
export const API_STATUS: Record<string, string> = {
  pending: "очікує", active: "активний", complete: "завершений", cancelled: "скасований", unsuccessful: "невдалий",
};
export const API_STATUS_DETAILS: Record<string, string> = {
  initiated: "ініційовано", definition: "визначення", defined: "визначено", appraisal: "оцінювання", appraised: "оцінено",
  structuring: "структурування", structured: "структуровано", applied: "подано",
};
