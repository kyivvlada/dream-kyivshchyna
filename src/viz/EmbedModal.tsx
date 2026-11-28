import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../state";
import { Filters } from "../lib/types";
import { dateShort } from "../lib/format";
import { GEO, hromadaLabel, DISTRICTS } from "../lib/geo";
import { VizDef } from "./registry";
import { DEFAULT_OPTIONS, VizOptions, specFromState, encodeSpec, siteBase } from "./options";
import { EmbedFrame } from "./EmbedFrame";
import { mapZoomStore } from "./context";

const DEVICES = [
  { id: "desktop", label: "Комп’ютер", w: 1024 },
  { id: "tablet", label: "Планшет", w: 768 },
  { id: "phone", label: "Смартфон", w: 375 },
] as const;

export function embedCode(kind: "iframe" | "js", url: string, title: string, o: VizOptions): string {
  const t = title.replace(/"/g, "&quot;");
  const w = o.responsive ? "100%" : /^\d+$/.test(o.width) ? o.width + "px" : o.width;
  const h = o.height ?? 600;
  if (kind === "iframe") {
    return `<iframe src="${url}" title="${t}" width="${o.responsive ? "100%" : o.width}" height="${h}" style="border:0;width:${w};max-width:100%;height:${h}px;display:block" loading="lazy" allow="fullscreen" allowfullscreen></iframe>`;
  }
  const auto = o.height == null;
  return `<div data-dream-kyiv-embed="${url}" style="width:${w};max-width:100%"></div>
<script>
(function () {
  var box = document.currentScript.previousElementSibling;
  var f = document.createElement("iframe");
  f.src = box.getAttribute("data-dream-kyiv-embed");
  f.title = "${t}";
  f.loading = "lazy";
  f.allow = "fullscreen";
  f.setAttribute("allowfullscreen", "");
  f.style.cssText = "border:0;width:100%;display:block;height:${auto ? 480 : h}px";
  box.appendChild(f);${auto ? `
  // висота підлаштовується під вміст: компонент надсилає її через postMessage
  window.addEventListener("message", function (e) {
    if (e.source === f.contentWindow && e.data && e.data.type === "dream-kyiv-embed" && e.data.height) {
      f.style.height = Math.ceil(e.data.height) + "px";
    }
  });` : ""}
})();
</script>`;
}

export function EmbedModal({ def, onClose }: { def: VizDef; onClose: () => void }) {
  const app = useApp();
  const [o, setO] = useState<VizOptions>(() => ({ ...DEFAULT_OPTIONS, date1: app.snap.date, date2: app.snapshots.length > 1 ? app.snapshots[app.snapshots.length - 2].date : null }));
  const [f, setF] = useState<Filters>(() => ({ ...app.filters }));
  const [device, setDevice] = useState<(typeof DEVICES)[number]["id"]>("desktop");
  const [codeKind, setCodeKind] = useState<"js" | "iframe">("js");
  const [msg, setMsg] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const set = <K extends keyof VizOptions>(k: K, v: VizOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const setIx = (k: keyof VizOptions["ix"], v: boolean) => setO((p) => ({ ...p, ix: { ...p.ix, [k]: v } }));

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ""; prev?.focus(); };
  }, []);

  // історичний режим фіксує дату: у посилання записуємо її явно
  const specOpts: VizOptions = { ...o, date1: o.mode === "dynamic" ? null : o.date1, date2: o.mode === "compare" ? o.date2 : null };
  const spec = specFromState(def.id, f, specOpts, def.kind === "map" ? mapZoomStore.z : null);
  const hash = encodeSpec(spec);
  const base = siteBase();
  const url = base + "#" + hash;
  const local = !/^https?:$/.test(location.protocol) || /^(localhost|127\.)/.test(location.hostname);
  const title = o.title || def.title(app);
  const code = embedCode(codeKind, url, title, o);

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); setMsg(`${what} скопійовано`); }
    catch {
      const ta = document.getElementById("emb-code") as HTMLTextAreaElement | null;
      ta?.select();
      setMsg("Не вдалося скопіювати автоматично — код виділено, натисніть Ctrl+C");
    }
  };

  // масштаб перегляду, щоб «комп’ютер» уміщався у вікні
  const [avail, setAvail] = useState(800);
  const [innerH, setInnerH] = useState(400);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!inner.current) return;
    const ro = new ResizeObserver(([e]) => setInnerH(e.contentRect.height));
    ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);
  const dw = DEVICES.find((d) => d.id === device)!.w;
  const scale = Math.min(1, avail / dw);
  const two = app.snapshots.length > 1;
  const chk = (id: string, label: string, v: boolean, on: (v: boolean) => void, hint?: string) => (
    <label className="emb-chk" htmlFor={id} title={hint}><input id={id} type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} /> {label}</label>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="emb-h" tabIndex={-1} ref={dialog}>
        <header className="modal-head">
          <div>
            <span className="eyebrow">Вбудувати на сайт</span>
            <h2 id="emb-h">{def.title(app)}</h2>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Закрити">✕</button>
        </header>

        <div className="modal-grid">
          <form className="emb-form" onSubmit={(e) => e.preventDefault()}>
            <fieldset>
              <legend>Дані</legend>
              <label className="emb-radio"><input type="radio" name="mode" checked={o.mode === "dynamic"} onChange={() => set("mode", "dynamic")} /> <b>Динамічний</b> — завжди найновіший зріз після оновлення сайту</label>
              <label className="emb-radio"><input type="radio" name="mode" checked={o.mode === "historical"} onChange={() => set("mode", "historical")} /> <b>Історичний</b> — зафіксовано на дату:</label>
              {o.mode === "historical" && (
                <select aria-label="Дата зрізу" value={o.date1 ?? ""} onChange={(e) => set("date1", e.target.value)}>
                  {app.snapshots.map((s) => <option key={s.date} value={s.date}>{dateShort(s.date)}</option>)}
                </select>
              )}
              <label className={"emb-radio" + (two && def.compare ? "" : " is-dis")}><input type="radio" name="mode" disabled={!two || !def.compare} checked={o.mode === "compare"} onChange={() => set("mode", "compare")} /> <b>Порівняльний</b> — два зрізи поруч</label>
              {!two && <p className="hint">На сайті поки один зріз (02.10.2026). Порівняння стане доступним після імпорту другого.</p>}
              {two && !def.compare && <p className="hint">Для цього компонента порівняння поруч не передбачено.</p>}
              {o.mode === "compare" && (
                <div className="emb-row">
                  <select aria-label="Перший зріз" value={o.date1 ?? ""} onChange={(e) => set("date1", e.target.value)}>{app.snapshots.map((s) => <option key={s.date} value={s.date}>{dateShort(s.date)}</option>)}</select>
                  <select aria-label="Другий зріз" value={o.date2 ?? ""} onChange={(e) => set("date2", e.target.value)}>{app.snapshots.map((s) => <option key={s.date} value={s.date}>{dateShort(s.date)}</option>)}</select>
                </div>
              )}
              <p className="hint">Фільтри беруться з поточного стану сторінки{Object.values(app.filters).some((v) => v != null && v !== "") ? " (є активні фільтри)" : ""}.
                {" "}<button type="button" className="linkish" onClick={() => setF({ ...app.filters, sector: null, subsector: null, community: null, initiator: null, stage: null, geo: null, bmin: null, bmax: null, district: null, q: "" })}>Вбудувати без фільтрів</button></p>
            </fieldset>

            {def.kind === "map" && (
              <fieldset>
                <legend>Карта</legend>
                <label className="emb-fld">Що показати
                  <select value={o.mapScope} onChange={(e) => set("mapScope", e.target.value as any)}>
                    <option value="oblast">Усю область</option>
                    <option value="district">Район</option>
                    <option value="hromada">Громаду</option>
                  </select>
                </label>
                {o.mapScope === "district" && (
                  <label className="emb-fld">Район
                    <select value={f.district ?? ""} onChange={(e) => setF({ ...f, district: e.target.value || null })}>
                      <option value="">— оберіть —</option>
                      {DISTRICTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </label>
                )}
                {o.mapScope === "hromada" && (
                  <label className="emb-fld">Громада
                    <select value={f.community ?? ""} onChange={(e) => setF({ ...f, community: e.target.value || null })}>
                      <option value="">— оберіть —</option>
                      {[...GEO.hromadas].sort((a, b) => a.name.localeCompare(b.name, "uk")).map((h) => <option key={h.id} value={hromadaLabel(h)}>{hromadaLabel(h)}</option>)}
                    </select>
                  </label>
                )}
                <p className="hint">Активний показник карти зберігається: {f.metric ? "обраний на сторінці" : "загальна вартість"}.</p>
                {chk("emb-labels", "Назви громад на карті", o.labels, (v) => set("labels", v))}
                {chk("emb-keepzoom", "Зберегти масштаб, вибраний на сторінці", o.keepZoom, (v) => set("keepZoom", v), "Наближення кнопками + / − на карті сторінки")}
              </fieldset>
            )}

            <fieldset>
              <legend>Оформлення</legend>
              <label className="emb-fld">Заголовок<input type="text" value={o.title} placeholder={def.title(app)} onChange={(e) => set("title", e.target.value)} /></label>
              <label className="emb-fld">Підзаголовок<input type="text" value={o.subtitle} placeholder={def.sub ? def.sub(app) : "без підзаголовка"} onChange={(e) => set("subtitle", e.target.value)} /></label>
              <div className="emb-row">
                <label className="emb-fld">Тема
                  <select value={o.theme} onChange={(e) => set("theme", e.target.value as any)}>
                    <option value="auto">Як у читача</option><option value="light">Світла</option><option value="dark">Темна</option><option value="transparent">Прозора</option>
                  </select>
                </label>
                <label className="emb-fld">Палітра
                  <select value={o.palette} onChange={(e) => set("palette", e.target.value as any)}>
                    <option value="standard">Кольори галузей</option><option value="mono">Одноколірна</option><option value="grey">Сіра</option>
                  </select>
                </label>
                <label className="emb-fld">Шрифти
                  <select value={o.font} onChange={(e) => set("font", e.target.value as any)}>
                    <option value="brand">Фірмові сайту</option><option value="system">Системні</option><option value="serif">З засічками</option>
                  </select>
                </label>
              </div>
              <div className="emb-checks">
                {chk("emb-legend", "Легенда", o.legend, (v) => set("legend", v))}
                {chk("emb-values", "Числові підписи", o.values, (v) => set("values", v))}
                {chk("emb-filters", "Панель фільтрів", o.filters, (v) => set("filters", v))}
                {chk("emb-logo", "Логотип «КиївВлада»", o.logo, (v) => set("logo", v))}
                {chk("emb-source", "Джерело даних", o.source, (v) => set("source", v))}
                {chk("emb-date", "Дата актуальності", o.date, (v) => set("date", v))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Інтерактивність</legend>
              <div className="emb-checks">
                {chk("ix-tips", "Підказки при наведенні", o.ix.tooltips, (v) => setIx("tooltips", v))}
                {chk("ix-clicks", "Натискання на елементи", o.ix.clicks, (v) => setIx("clicks", v))}
                {chk("ix-projects", "Картки проєктів", o.ix.projects, (v) => setIx("projects", v))}
                {chk("ix-sort", "Сортування таблиць", o.ix.sort, (v) => setIx("sort", v))}
                {chk("ix-search", "Пошук", o.ix.search, (v) => setIx("search", v))}
                {def.kind === "map" && chk("ix-zoom", "Масштабування карти", o.ix.zoom, (v) => setIx("zoom", v))}
                {chk("ix-fs", "Кнопка «На весь екран»", o.ix.fullscreen, (v) => setIx("fullscreen", v))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Розмір</legend>
              {chk("emb-resp", "Ширина за шириною колонки (адаптивно)", o.responsive, (v) => set("responsive", v))}
              <div className="emb-row">
                {!o.responsive && <label className="emb-fld">Ширина, px<input type="number" min={280} max={2400} value={/^\d+$/.test(o.width) ? o.width : 720} onChange={(e) => set("width", String(Math.max(280, +e.target.value || 720)))} /></label>}
                <label className="emb-fld">Висота
                  <select value={o.height == null ? "auto" : "fixed"} onChange={(e) => set("height", e.target.value === "auto" ? null : 600)}>
                    <option value="auto">Автоматично за вмістом</option><option value="fixed">Фіксована</option>
                  </select>
                </label>
                {o.height != null && <label className="emb-fld">Висота, px<input type="number" min={200} max={3000} value={o.height} onChange={(e) => set("height", Math.max(200, +e.target.value || 600))} /></label>}
              </div>
              {o.height == null && codeKind === "iframe" && <p className="hint">Автовисоту дає лише JavaScript-код. У коді iframe буде висота 600 px.</p>}
            </fieldset>

          </form>

          <div className="emb-right">
            <div className="emb-preview-head">
              <span className="kpi-l">Попередній перегляд</span>
              <div className="seg" role="group" aria-label="Пристрій">
                {DEVICES.map((d) => <button key={d.id} type="button" aria-pressed={device === d.id} onClick={() => setDevice(d.id)}>{d.label}</button>)}
              </div>
            </div>
            <div className="emb-preview" ref={box} style={{ height: Math.min(innerH * scale + 2, 640) }}>
              <div className="emb-device" ref={inner} style={{ width: dw, transform: `scale(${scale})` }}>
                <EmbedFrame def={def} opts={specOpts} filters={f} snapshots={app.snapshots} zoom={o.keepZoom ? mapZoomStore.z : null} />
              </div>
            </div>

            <div className="emb-code-head">
              <div className="seg" role="group" aria-label="Тип коду">
                <button type="button" aria-pressed={codeKind === "js"} onClick={() => setCodeKind("js")}>JavaScript</button>
                <button type="button" aria-pressed={codeKind === "iframe"} onClick={() => setCodeKind("iframe")}>iframe</button>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => copy(code, "Код")}>Копіювати код</button>
              <button type="button" className="btn" onClick={() => copy(url, "Посилання")}>Копіювати посилання</button>
            </div>
            <textarea id="emb-code" className="emb-code" readOnly value={code} rows={codeKind === "js" ? 14 : 4} onFocus={(e) => e.currentTarget.select()} aria-label="Код для вставки" />
            <p className="hint" role="status">{msg || (codeKind === "js"
              ? "JavaScript-код створює адаптивний iframe і сам підлаштовує висоту. У WordPress вставте його в блок «Власний HTML»."
              : "Код iframe працює в будь-якій CMS, що дозволяє iframe. Висота фіксована.")}</p>
            {local && <p className="hint warn">Сайт відкрито локально ({location.host || "файл"}). Код запрацює на інших сайтах після публікації на GitHub Pages — відкрийте це вікно на опублікованому сайті, щоб отримати код із правильною адресою.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
