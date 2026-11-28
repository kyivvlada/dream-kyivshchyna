import React, { createContext, useContext } from "react";
import { applyFilters, buildDicts, Dicts, sumBudget } from "./lib/data";
import { Filters, Project, Snapshot, View } from "./lib/types";

export interface AppCtx {
  snap: Snapshot;
  snapshots: Snapshot[];
  dicts: Dicts;
  view: View;
  filters: Filters;
  included: Project[]; // включені після фільтрів
  excluded: Project[]; // виключені після фільтрів
  portfolioTotal: number; // сума всіх включених, без фільтрів
  setFilters: (patch: Partial<Filters>, view?: View) => void;
  resetFilters: () => void;
  go: (view: View, patch?: Partial<Filters>) => void;
  openProject: (code: string) => void;
  hrefFor: (view: View, patch?: Partial<Filters>) => string;
  setDate: (d: string) => void;
  /** Режим вбудовування: компонент показано окремо від сайту. */
  embed?: boolean;
  /** Відкрити вбудовування для візуалізації (лише на сайті). */
  openEmbed?: (vizId: string) => void;
  /** Відкрити завантаження PNG для візуалізації (лише на сайті). */
  openPng?: (vizId: string) => void;
}
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);

/** Контекст для довільного зрізу й фільтрів — використовується сайтом і вбудованими компонентами. */
export function makeCtx(
  snap: Snapshot,
  snapshots: Snapshot[],
  filters: Filters,
  view: View,
  h: Pick<AppCtx, "setFilters" | "resetFilters" | "go" | "openProject" | "hrefFor" | "setDate"> & { embed?: boolean; openEmbed?: (id: string) => void; openPng?: (id: string) => void },
): AppCtx {
  return {
    snap, snapshots, dicts: buildDicts(snap), view, filters,
    included: applyFilters(snap.included, filters),
    excluded: applyFilters(snap.excluded, filters),
    portfolioTotal: sumBudget(snap.included),
    ...h,
  };
}

/** Перевизначити частину контексту для вкладеного дерева (наприклад, другого зрізу в режимі порівняння). */
export function CtxOverride({ value, children }: { value: AppCtx; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
