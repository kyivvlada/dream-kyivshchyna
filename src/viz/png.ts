import React from "react";
import { createRoot } from "react-dom/client";
import { toCanvas } from "html-to-image";

export interface SizePreset { id: string; label: string; w: number | null; h: number | null }
export const SIZE_PRESETS: SizePreset[] = [
  { id: "orig", label: "Оригінальний розмір", w: null, h: null },
  { id: "fhd", label: "1920 × 1080 (презентація, відео)", w: 1920, h: 1080 },
  { id: "og", label: "1200 × 630 (соцмережі, посилання)", w: 1200, h: 630 },
  { id: "sq", label: "1080 × 1080 (квадрат)", w: 1080, h: 1080 },
  { id: "portrait", label: "1080 × 1350 (Instagram, вертикаль)", w: 1080, h: 1350 },
  { id: "custom", label: "Довільний розмір", w: null, h: null },
];

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** SVG клонується без таблиць стилів сайту, тож стилі, задані класами (заливка «none» контурів, підписи),
 *  переносимо на самі елементи. Інакше, наприклад, контури районів заливаються чорним і закривають карту. */
const SVG_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linejoin", "stroke-linecap", "opacity",
  "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "paint-order", "filter", "visibility", "display"];
function inlineSvgStyles(root: HTMLElement) {
  root.querySelectorAll<SVGElement>("svg, svg *").forEach((el) => {
    if (el.closest("defs") && !(el instanceof SVGPatternElement)) {
      // елементи візерунків: лише заливки й лінії
    }
    const cs = getComputedStyle(el);
    SVG_PROPS.forEach((p) => {
      let v = cs.getPropertyValue(p);
      if (!v) return;
      if (p === "fill" || p === "stroke") v = v.replace(/url\("?[^#")]*#([^")]+)"?\)/, "url(#$1)");
      el.style.setProperty(p, v);
    });
  });
}

/** Малює React-вузол поза екраном заданої ширини (CSS px) і повертає canvas. */
async function renderOffscreen(node: React.ReactElement, cssWidth: number, pixelRatio: number, bg: string): Promise<HTMLCanvasElement> {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${cssWidth}px;pointer-events:none;z-index:-1`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    root.render(node);
    // графіки міряють ширину через ResizeObserver і перемальовуються — даємо їм кілька кадрів
    await nextFrame(); await nextFrame(); await wait(250); await nextFrame();
    try { await (document as any).fonts?.ready; } catch { /* без шрифтів */ }
    const el = host.firstElementChild as HTMLElement;
    inlineSvgStyles(el);
    const opts: any = { pixelRatio, backgroundColor: bg, cacheBust: false, width: cssWidth, height: el.scrollHeight };
    try {
      return await toCanvas(el, opts);
    } catch {
      // таблиці стилів шрифтів з іншого домену можуть бути недоступні — тоді знімок із системними шрифтами
      return await toCanvas(el, { ...opts, skipFonts: true });
    }
  } finally {
    root.unmount();
    host.remove();
  }
}

export interface PngRequest {
  node: React.ReactElement; // компонент для знімка
  preset: SizePreset;
  customW: number;
  customH: number;
  origWidth: number; // ширина картки на сторінці, CSS px
  quality: 1 | 2 | 3; // для оригінального розміру
  bg: string;
}

/**
 * Оригінальний розмір: ширина як на сторінці, висота за вмістом, щільність 1x/2x/3x.
 * Фіксований розмір: компонент верстається під цю ширину з подвійною щільністю і вписується
 * в кадр без обрізання (по центру, з полями кольору тла).
 */
export async function makePng(r: PngRequest): Promise<{ blob: Blob; w: number; h: number; fitted: number }> {
  const W = r.preset.id === "custom" ? r.customW : r.preset.w;
  const H = r.preset.id === "custom" ? r.customH : r.preset.h;
  if (!W || !H) {
    const c = await renderOffscreen(r.node, Math.max(320, Math.round(r.origWidth)), r.quality, r.bg);
    return { blob: await toBlob(c), w: c.width, h: c.height, fitted: 1 };
  }
  // ширина верстки: половина ширини кадру (для щільності 2x), але не вужче 360 і не ширше 1400 CSS px
  const density = 2;
  const cssW = Math.min(1400, Math.max(360, Math.round(W / density)));
  const src = await renderOffscreen(r.node, cssW, density * 1.5, r.bg); // запас різкості для зменшення
  const out = document.createElement("canvas");
  out.width = W; out.height = H;
  const g = out.getContext("2d")!;
  g.fillStyle = r.bg;
  g.fillRect(0, 0, W, H);
  const k = Math.min(W / src.width, H / src.height);
  const dw = src.width * k, dh = src.height * k;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
  // fitted < 1: вміст довелося зменшити, щоб вмістився по висоті
  return { blob: await toBlob(out), w: W, h: H, fitted: Math.min(1, (k * src.width) / W) };
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));

/** Збереження файлу через тимчасове посилання браузера. */
export async function savePng(filename: string, blob: Blob): Promise<string> {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return `Завантажено: ${filename}`;
  } catch {
    return "Не вдалося зберегти файл";
  }
}

export function slug(s: string) {
  const map: Record<string, string> = { а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia" };
  return s.toLowerCase().split("").map((c) => map[c] ?? c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "dream";
}
