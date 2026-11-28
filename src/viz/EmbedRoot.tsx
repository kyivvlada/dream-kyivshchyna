import React, { useEffect, useState } from "react";
import { Snapshot } from "../lib/types";
import { decodeSpec, mergeOptions, filtersFromSpec } from "./options";
import { vizById } from "./registry";
import { EmbedFrame } from "./EmbedFrame";

/** Режим вбудовування: #embed-<ідентифікатор>-o<налаштування>. Лише компонент, без меню, шапки й підвалу сайту. */
export function EmbedRoot({ snapshots }: { snapshots: Snapshot[] }) {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const spec = decodeSpec(hash);
  const def = spec ? vizById(spec.id) : null;
  const opts = mergeOptions(spec?.o || {});

  // тема — на рівні документа, щоб фон сторінки в iframe теж її мав
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("is-embed");
    if (opts.theme === "light" || opts.theme === "dark") root.setAttribute("data-theme", opts.theme);
    else root.removeAttribute("data-theme");
    root.classList.toggle("emb-transparent", opts.theme === "transparent");
    document.title = def ? def.title({ filters: filtersFromSpec(spec!.f) } as any) + " · Проєкти Київщини" : "Проєкти Київщини";
  }, [hash]);

  // адаптивна висота: батьківська сторінка отримує висоту вмісту
  useEffect(() => {
    if (window.parent === window) return;
    let last = 0;
    const send = () => {
      const h = Math.ceil(document.documentElement.scrollHeight);
      if (Math.abs(h - last) > 1) {
        last = h;
        window.parent.postMessage({ type: "dream-kyiv-embed", height: h, id: spec?.id }, "*");
      }
    };
    const ro = new ResizeObserver(send);
    ro.observe(document.body);
    send();
    return () => ro.disconnect();
  }, [hash]);

  if (!spec || !def) {
    return (
      <div className="embed-missing" role="alert">
        <p><b>Компонент не знайдено.</b> Посилання для вбудовування пошкоджене або цієї візуалізації більше немає на сайті «Проєкти Київщини».</p>
      </div>
    );
  }
  return <EmbedFrame key={hash} def={def} opts={opts} filters={filtersFromSpec(spec.f)} snapshots={snapshots} zoom={opts.keepZoom ? spec.z ?? null : null} standalone />;
}
