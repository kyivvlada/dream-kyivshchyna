import { Project } from "./types";
import { communityKey } from "./data";

const COLS: [string, (p: Project) => string | number | null][] = [
  ["Код DREAM", (p) => p.code],
  ["Назва проєкту", (p) => p.name],
  ["Галузь", (p) => p.sector],
  ["Підсектор", (p) => p.subsector],
  ["Громада", (p) => communityKey(p)],
  ["Громада (як у джерелі)", (p) => p.communityRaw],
  ["Територія (як у джерелі)", (p) => p.territory],
  ["Ініціатор", (p) => p.initiator],
  ["Бюджет проєкту, грн", (p) => p.budget],
  ["Вартість активного рішення, грн", (p) => p.activeCost],
  ["Стадія підготовки", (p) => p.stage],
  ["Входження до ЄПП", (p) => p.portfolio],
  ["Посилання на картку", (p) => p.url],
];

const cell = (v: string | number | null) => {
  if (v == null) return "";
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV з роздільником «;» і BOM — коректно відкривається в українському Excel. */
export function toCSV(rows: Project[]): string {
  const lines = [COLS.map((c) => cell(c[0])).join(";")];
  rows.forEach((p) => lines.push(COLS.map((c) => cell(c[1](p))).join(";")));
  return "﻿" + lines.join("\r\n");
}

/** Зберігає файл через тимчасове посилання браузера. */
export async function saveCSV(filename: string, text: string): Promise<string> {
  try {
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
    return "Файл завантажено";
  } catch {
    return "Не вдалося зберегти файл";
  }
}

/** CSV для довільної таблиці (рейтинг громад тощо). */
export function tableCSV(header: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [header.map((h) => cell(h)).join(";")];
  rows.forEach((r) => lines.push(r.map((v) => cell(v ?? null)).join(";")));
  return "\ufeff" + lines.join("\r\n");
}
