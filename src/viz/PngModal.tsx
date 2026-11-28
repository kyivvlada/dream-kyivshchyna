import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../state";
import { dateShort } from "../lib/format";
import { VizDef } from "./registry";
import { DEFAULT_OPTIONS, VizOptions } from "./options";
import { EmbedFrame } from "./EmbedFrame";
import { mapZoomStore } from "./context";
import { SIZE_PRESETS, makePng, savePng, slug } from "./png";

/** Вікно «Завантажити PNG»: розмір, якість, елементи зображення, живий перегляд готового файлу. */
export function PngModal({ def, onClose }: { def: VizDef; onClose: () => void }) {
  const app = useApp();
  const [preset, setPreset] = useState("orig");
  const [cw, setCw] = useState(1600);
  const [ch, setCh] = useState(900);
  const [quality, setQuality] = useState<1 | 2 | 3>(2);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [o, setO] = useState<VizOptions>(() => ({
    ...DEFAULT_OPTIONS,
    mode: "historical", date1: app.snap.date, // знімок фіксує дату, яку видно на сторінці
    mapScope: app.filters.community ? "hromada" : app.filters.district ? "district" : "oblast",
    ix: { ...DEFAULT_OPTIONS.ix, tooltips: false, fullscreen: false },
  }));
  const [img, setImg] = useState<{ url: string; blob: Blob; w: number; h: number; fitted: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const runId = useRef(0);
  const set = <K extends keyof VizOptions>(k: K, v: VizOptions[K]) => setO((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ""; prev?.focus(); };
  }, []);

  const p = SIZE_PRESETS.find((x) => x.id === preset)!;
  const origWidth = document.getElementById("viz-" + def.id)?.getBoundingClientRect().width || 800;
  const bg = theme === "dark" ? "#0f131b" : "#f5f7fa";

  // перегляд перераховується після кожної зміни (із затримкою, щоб не малювати на кожну літеру)
  useEffect(() => {
    const id = ++runId.current;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const r = await makePng({
          node: (
            <div className={"png-root th-" + theme}>
              <EmbedFrame def={def} opts={{ ...o, theme }} filters={app.filters} snapshots={app.snapshots} zoom={o.keepZoom ? mapZoomStore.z : null} exporting />
            </div>
          ),
          preset: p, customW: cw, customH: ch, origWidth, quality, bg,
        });
        if (id !== runId.current) return;
        setImg((old) => { if (old) URL.revokeObjectURL(old.url); return { ...r, url: URL.createObjectURL(r.blob) }; });
        setMsg("");
      } catch (e: any) {
        if (id === runId.current) setMsg("Не вдалося створити зображення: " + (e?.message || "помилка браузера"));
      } finally {
        if (id === runId.current) setBusy(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [preset, cw, ch, quality, theme, JSON.stringify(o)]);
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.url); }, []);

  const filename = `${slug(o.title || def.title(app))}-${dateShort(app.snap.date).replace(/\./g, "-")}-${img ? `${img.w}x${img.h}` : "png"}.png`;
  const chk = (id: string, label: string, v: boolean, on: (v: boolean) => void) => (
    <label className="emb-chk" htmlFor={id}><input id={id} type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} /> {label}</label>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="png-h" tabIndex={-1} ref={dialog}>
        <header className="modal-head">
          <div>
            <span className="eyebrow">Завантажити PNG</span>
            <h2 id="png-h">{def.title(app)}</h2>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Закрити">✕</button>
        </header>
        <div className="modal-grid">
          <form className="emb-form" onSubmit={(e) => e.preventDefault()}>
            <fieldset>
              <legend>Розмір</legend>
              {SIZE_PRESETS.map((s) => (
                <label key={s.id} className="emb-radio"><input type="radio" name="png-size" checked={preset === s.id} onChange={() => setPreset(s.id)} /> {s.label}</label>
              ))}
              {preset === "custom" && (
                <div className="emb-row">
                  <label className="emb-fld">Ширина, px<input type="number" min={200} max={6000} value={cw} onChange={(e) => setCw(Math.min(6000, Math.max(200, +e.target.value || 200)))} /></label>
                  <label className="emb-fld">Висота, px<input type="number" min={200} max={6000} value={ch} onChange={(e) => setCh(Math.min(6000, Math.max(200, +e.target.value || 200)))} /></label>
                </div>
              )}
              {preset === "orig" ? (
                <label className="emb-fld">Якість (щільність пікселів)
                  <select value={quality} onChange={(e) => setQuality(+e.target.value as 1 | 2 | 3)}>
                    <option value={1}>1x — як на екрані</option><option value={2}>2x — висока (рекомендовано)</option><option value={3}>3x — для друку</option>
                  </select>
                </label>
              ) : (
                <p className="hint">Компонент верстається під цей формат з подвійною щільністю і вписується в кадр повністю, без обрізання.</p>
              )}
            </fieldset>
            <fieldset>
              <legend>Що показати на зображенні</legend>
              {chk("png-title", "Заголовок", o.showTitle, (v) => set("showTitle", v))}
              {o.showTitle && <label className="emb-fld">Свій заголовок<input type="text" value={o.title} placeholder={def.title(app)} onChange={(e) => set("title", e.target.value)} /></label>}
              {chk("png-sub", "Підзаголовок", o.showSub, (v) => set("showSub", v))}
              <div className="emb-checks">
                {chk("png-legend", "Легенда", o.legend, (v) => set("legend", v))}
                {chk("png-values", "Числові підписи", o.values, (v) => set("values", v))}
                {chk("png-logo", "Логотип «КиївВлада»", o.logo, (v) => set("logo", v))}
                {chk("png-source", "Джерело даних", o.source, (v) => set("source", v))}
                {chk("png-date", "Дата актуальності", o.date, (v) => set("date", v))}
                {def.kind === "map" && chk("png-labels", "Назви громад", o.labels, (v) => set("labels", v))}
              </div>
              <label className="emb-fld">Тема
                <select value={theme} onChange={(e) => setTheme(e.target.value as any)}><option value="light">Світла</option><option value="dark">Темна</option></select>
              </label>
              <p className="hint">Кнопки, перемикачі, пошук і навігація на зображення не потрапляють. Фільтри й дата — як зараз на сторінці ({dateShort(app.snap.date)}).
                {def.kind === "table" && " Для таблиці — рядки поточної сторінки таблиці."}
                {def.kind === "map" && " Масштаб — як на карті сторінки."}</p>
            </fieldset>
          </form>

          <div className="emb-right">
            <div className="png-preview" aria-busy={busy}>
              {img ? <img src={img.url} alt={`Попередній перегляд PNG: ${def.title(app)}`} style={{ aspectRatio: `${img.w} / ${img.h}` }} /> : <p className="hint">Готуємо зображення…</p>}
              {busy && img && <span className="png-busy">оновлюємо…</span>}
            </div>
            <div className="emb-code-head">
              <span className="hint">{img ? `${img.w} × ${img.h} px · ${(img.blob.size / 1024).toFixed(0)} КБ` : ""}{img && img.fitted < 0.98 ? " · вміст зменшено, щоб вписатися в кадр" : ""}</span>
              <button type="button" className="btn btn-primary" disabled={!img || busy}
                onClick={async () => img && setMsg(await savePng(filename, img.blob))}>Завантажити PNG</button>
            </div>
            <p className="hint" role="status">{msg}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
