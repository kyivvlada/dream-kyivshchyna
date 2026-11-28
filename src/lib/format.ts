const nf = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** Точна сума з українським форматуванням: «30 700 721 202 грн». */
export function uah(v: number | null | undefined): string {
  if (v == null) return "немає даних";
  return nf.format(v).replace(/ /g, " ") + " грн";
}
export function int(v: number): string {
  return nf.format(v).replace(/ /g, " ");
}
/** Скорочена сума для графіків: «30,7 млрд грн». */
export function short(v: number | null | undefined, withUnit = true): string {
  if (v == null) return "—";
  const a = Math.abs(v);
  let s: string;
  if (a >= 1e9) s = nf2.format(v / 1e9) + " млрд";
  else if (a >= 1e6) s = nf1.format(v / 1e6) + " млн";
  else if (a >= 1e3) s = nf1.format(v / 1e3) + " тис.";
  else s = nf.format(v);
  return withUnit ? s + " грн" : s;
}
export function pct(part: number, whole: number): string {
  if (!whole) return "—";
  const p = (part / whole) * 100;
  return (p < 0.1 && p > 0 ? "<0,1" : nf1.format(p)) + "%";
}
export function dateUk(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  return `${d} ${months[m - 1]} ${y} року`;
}
export function dateShort(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** Слова «проєкт» у потрібній формі. */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
export const projectsWord = (n: number) => plural(n, "проєкт", "проєкти", "проєктів");

const KODA = /\s*КИЇВСЬКОЇ ОБЛАСНОЇ ДЕРЖАВНОЇ АДМІНІСТРАЦІЇ\s*$/i;
/** Коротка назва ініціатора для фільтрів і таблиці. Повна — у картці. */
export function shortInitiator(s: string | null): string {
  if (!s) return "Не вказано";
  const hasKoda = KODA.test(s);
  let t = s.replace(KODA, "").toLowerCase();
  t = t.charAt(0).toUpperCase() + t.slice(1);
  t = t.replace(/київськ/g, "Київськ").replace(/«(\S)/g, (_m, c) => "«" + c.toUpperCase());
  return hasKoda ? t + " КОДА" : t;
}
