import { createContext, useContext } from "react";
import { VizOptions } from "./options";

/** Налаштування вбудованого компонента для вкладених елементів (карта, таблиці). На сайті — null. */
export interface VizRuntime {
  opts: VizOptions;
  zoom?: [number, number, number] | null; // початковий масштаб карти
}
export const VizOptsCtx = createContext<VizRuntime | null>(null);
export const useVizOptions = () => useContext(VizOptsCtx)?.opts ?? null;
export const useVizZoom = () => useContext(VizOptsCtx)?.zoom ?? null;

/** Останній масштаб карти — щоб «зберегти вибраний масштаб» у коді вбудовування. */
export const mapZoomStore: { z: [number, number, number] | null } = { z: null };
