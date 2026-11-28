#!/usr/bin/env python3
"""
Імпорт знімка DREAM (Excel) у формат сайту.

Використання:
    python3 scripts/import_dream.py input/Kyiv_region_DREAM_YYYY-MM-DD.xlsx [ще файли...] [--force]

  --force  записати зріз, навіть якщо кількість проєктів різко впала (лише якщо ви впевнені, що це не помилка)

Підтримує обидва формати, які трапляються в роботі:
  * базовий файл («Зведення», «349 включених», «71 у фільтрі Виключено»);
  * файл моніторингу («Зведення», «Поточний портфель», «Виключені», «Зміни від бази», «Потребує перевірки»).

Аркуші з проєктами розпізнаються за вмістом (колонки «Код DREAM» і «Входження до ЄПП»),
а не за назвою: включені — де всі записи «Включено», виключені — де є «Виключено».
Колонки зіставляються за заголовками. Невідомі додаткові колонки зберігаються як «extra»
і показуються в картці проєкту.

Пише public/data/snapshots/<дата>.json, оновлює public/data/manifest.json і журнал змін public/data/changelog.json.
Підсумки та рейтинги в JSON не записуються — сайт рахує їх із рядків.
Залежність: openpyxl.
"""
import json, re, sys, os, datetime, collections
import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dream_common as dc

# ключ → можливі заголовки (точний збіг або початок рядка)
COLS = {
    "n": ["№"],
    "name": ["Назва проєкту"],
    "communityRaw": ["Громада за геоданими DREAM", "Громада"],  # оновлений базовий файл: «Громада»
    "territory": ["Територія у геоданих DREAM", "Територія"],
    "sector": ["Галузь"],
    "subsector": ["Підсектор"],
    "initiator": ["Ініціатор"],
    "budget": ["Бюджет проєкту, грн"],
    "activeCost": ["Вартість активного рішення, грн"],
    "stage": ["Стадія підготовки"],
    "portfolio": ["Входження до ЄПП"],
    "code": ["Код DREAM"],
    "url": ["Посилання на картку"],
    "updated": ["Оновлення запису DREAM"],  # також «Оновлення запису DREAM (поточне, з джерела)»
    # необов'язкові: з'являться на карті автоматично, щойно колонки будуть у файлі
    "funded": ["Забезпечене фінансування, грн", "Обсяг забезпеченого фінансування, грн"],
    "need": ["Потреба у фінансуванні, грн"],
}
REQUIRED = ["name", "code", "budget", "sector"]
OPTIONAL = {"updated"}  # колонки, відсутність яких не є помилкою
SILENT_OPTIONAL = {"funded", "need"}  # про їхню відсутність не попереджаємо: їх просто ще немає в джерелі
UNDET = "Не визначено в геоданих DREAM"
DATE_RE = re.compile(r"(\d{2})\.(\d{2})\.(\d{4})")


def norm_str(v):
    if v is None:
        return None
    if isinstance(v, datetime.datetime):
        return v.strftime("%d.%m.%Y")
    s = str(v).replace(" ", " ").strip()
    return s or None


def norm_num(v):
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return int(v) if float(v).is_integer() else float(v)
    s = re.sub(r"[\s ]", "", str(v)).replace(",", ".")
    try:
        f = float(s)
        return int(f) if f.is_integer() else f
    except ValueError:
        return None


def parse_community(raw):
    """Повертає (status, community, communities, communityCode)."""
    raw = norm_str(raw)
    if raw is None:
        return "undetermined", None, [], None
    if raw.startswith(UNDET):
        m = re.search(r"код громади:\s*(\S+)", raw)
        return "undetermined", None, [], (m.group(1) if m else None)
    # «Петрівська громада; код громади: UA…» — одна громада з кодом, а не дві громади
    code = None
    m = re.search(r"код громади:\s*(\S+)", raw)
    if m:
        code = m.group(1)
    parts = [p.strip() for p in raw.split(";") if p.strip() and not p.strip().lower().startswith("код громади")]
    if not parts:
        return "undetermined", None, [], code
    if len(parts) > 1:
        return "multiple", None, parts, code
    return "single", parts[0], [parts[0]], code


def parse_updated(v, issues, sheet):
    if isinstance(v, datetime.datetime):
        if v.year < 2000:
            issues.add(f"{sheet}: колонка «Оновлення запису DREAM» містить дату {v:%d.%m.%Y} "
                       f"(імовірно, число {(v - datetime.datetime(1899, 12, 30)).days} відформатоване як дата). "
                       "Дату оновлення не показано як достовірну.")
            return None, v.strftime("%d.%m.%Y")
        return v.strftime("%Y-%m-%d"), v.strftime("%d.%m.%Y")
    s = norm_str(v)
    m = DATE_RE.search(s or "")
    if m:
        return f"{m.group(3)}-{m.group(2)}-{m.group(1)}", s
    return None, s


def header_index(ws):
    header = [norm_str(c.value) for c in ws[1]]
    idx = {}
    for key, titles in COLS.items():
        for i, h in enumerate(header):
            if h and any(h == t or h.startswith(t + " (") for t in titles):
                idx[key] = i
                break
    return header, idx


def is_project_sheet(ws):
    _, idx = header_index(ws)
    return all(k in idx for k in REQUIRED) and "portfolio" in idx


def read_sheet(ws, issues):
    header, idx = header_index(ws)
    for key in COLS:
        if key not in idx:
            if key in SILENT_OPTIONAL:
                continue
            if key in OPTIONAL:
                issues.add(f"{ws.title}: колонки «{COLS[key][0]}» у файлі немає — дату оновлення запису для цього аркуша не показано.")
            else:
                issues.add(f"{ws.title}: не знайдено колонку «{COLS[key][0]}»")
    extra_cols = [(i, h) for i, h in enumerate(header) if h and i not in idx.values()]
    rows = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not any(v is not None and str(v).strip() != "" for v in r):
            continue
        g = lambda k: r[idx[k]] if k in idx and idx[k] < len(r) else None
        status, community, communities, ccode = parse_community(g("communityRaw"))
        upd_iso, upd_raw = parse_updated(g("updated"), issues, ws.title)
        extra = {}
        for i, h in extra_cols:
            v = norm_str(r[i]) if i < len(r) else None
            if v is not None:
                extra[h] = v
        row = {
            "n": norm_num(g("n")),
            "code": norm_str(g("code")),
            "name": norm_str(g("name")),
            "sector": norm_str(g("sector")),
            "subsector": norm_str(g("subsector")),
            "communityRaw": norm_str(g("communityRaw")),
            "communityStatus": status,
            "community": community,
            "communities": communities,
            "communityCode": ccode,
            "territory": norm_str(g("territory")),
            "initiator": norm_str(g("initiator")),
            "budget": norm_num(g("budget")),
            "activeCost": norm_num(g("activeCost")),
            "stage": norm_str(g("stage")),
            "portfolio": norm_str(g("portfolio")),
            "url": norm_str(g("url")),
            "updated": upd_iso,
            "updatedRaw": upd_raw,
        }
        if "funded" in idx:
            row["funded"] = norm_num(g("funded"))
        if "need" in idx:
            row["need"] = norm_num(g("need"))
        if extra:
            row["extra"] = extra
        rows.append(row)
    return rows


def classify_project_sheets(wb):
    inc = exc = None
    for ws in wb.worksheets:
        if not is_project_sheet(ws):
            continue
        _, idx = header_index(ws)
        vals = collections.Counter(norm_str(r[idx["portfolio"]]) for r in ws.iter_rows(min_row=2, values_only=True)
                                   if r and any(v is not None for v in r))
        if any(v and "Виключено" in v for v in vals):
            exc = exc or ws
        elif vals and all(v == "Включено" for v in vals):
            inc = inc or ws
    return inc, exc


def parse_summary(ws):
    """Читає аркуш «Зведення» в одному з двох форматів."""
    out = {"title": None, "date": None, "metrics": {}, "notes": [], "sectorTable": [], "links": [], "format": "base"}
    rows = [list(r) + [None] * 6 for r in ws.iter_rows(values_only=True)]
    monitoring = any(r[0] == "Показник" and r[1] == "Поточний збір" for r in rows)
    out["format"] = "monitoring" if monitoring else "base"
    in_sector = False
    for r in rows:
        a, b, c, d, e, f = r[:6]
        a = norm_str(a)
        if a and "станом на" in a and out["title"] is None:
            out["title"] = a
            m = DATE_RE.search(a)
            if m:
                out["date"] = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        if monitoring and a == "Дата й час збору":
            out["title"] = f"Моніторинг ЄПП Київщини, збір {norm_str(b)}"
            m = DATE_RE.search(norm_str(b) or "")
            if m:
                out["date"] = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        # базовий формат: примітки в колонках E–F можуть стояти в тих самих рядках, що й галузева таблиця
        if not monitoring and e and f and e not in ("Столбец1",):
            if isinstance(f, str) and f.startswith("http"):
                out["links"].append({"label": str(e).strip(), "url": f.strip()})
            else:
                out["notes"].append({"label": str(e).strip(), "text": str(f).strip()})
        if a == "Галузь" and b in ("Кількість проєктів", "Кількість"):
            in_sector = True
            continue
        if in_sector:
            if a and isinstance(b, (int, float)) and a != "Разом":
                out["sectorTable"].append({
                    "sector": a, "count": int(b), "budget": norm_num(c),
                    "dreamAggregate": norm_num(d) if monitoring else None,
                })
                continue
            if not a or a == "Разом":
                in_sector = a == "Разом" and False
                if not a:
                    in_sector = False
                continue
        if a and isinstance(b, (int, float)):
            out["metrics"][a] = norm_num(b)
        if monitoring:
            if a and norm_str(e) and a not in ("Показник",):
                out["notes"].append({"label": a, "text": norm_str(e)})
            for v in (b, a):
                if isinstance(v, str) and v.startswith("http"):
                    out["links"].append({"label": "Джерело", "url": v.strip()})
    return out


def find_sheet(wb, pattern):
    for ws in wb.worksheets:
        if re.search(pattern, ws.title, re.I):
            return ws
    return None


def read_table(ws):
    """Довільна таблиця з заголовком у першому рядку → список словників (для журналу змін і питань)."""
    if ws is None:
        return []
    header = [norm_str(c.value) for c in ws[1]]
    out = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not any(v is not None and str(v).strip() != "" for v in r):
            continue
        out.append({h: norm_str(v) for h, v in zip(header, r) if h and norm_str(v) is not None})
    return out


def metric(m, *names):
    for n in names:
        if n in m:
            return m[n]
    return None


def import_file(path):
    issues = set()
    wb = openpyxl.load_workbook(path, data_only=True)
    s_ws = find_sheet(wb, r"^Зведення")
    i_ws, x_ws = classify_project_sheets(wb)
    if not i_ws:
        sys.exit(f"{path}: не знайдено аркуш включених проєктів (потрібні колонки «Код DREAM» і «Входження до ЄПП»)")
    summary = parse_summary(s_ws) if s_ws else {"metrics": {}, "notes": [], "links": [], "sectorTable": []}
    included = read_sheet(i_ws, issues)
    excluded = read_sheet(x_ws, issues) if x_ws else []

    date = summary.get("date")
    if not date:
        m = re.search(r"(\d{4}-\d{2}-\d{2})", os.path.basename(path))
        date = m.group(1) if m else None
    if not date:
        sys.exit(f"{path}: не вдалося визначити дату зрізу")

    met = summary.get("metrics", {})
    dream_aggregate = metric(met, "Агрегат бюджету DREAM, грн")
    for n in summary.get("notes", []):
        mm = re.search(r"Агрегований показник DREAM:\s*([\d\s ]+)\s*грн", n["text"])
        if mm and dream_aggregate is None:
            dream_aggregate = int(re.sub(r"\D", "", mm.group(1)))

    checks = []
    def chk(label, ok, detail):
        checks.append({"label": label, "ok": bool(ok), "detail": detail})
    fmt = lambda x: f"{x:,}".replace(",", " ") if isinstance(x, (int, float)) else "—"

    for name, rows, keys in (("Включені", included, ("Включені проєкти",)),
                              ("Виключені", excluded, ("Записи у фільтрі «Виключено»",))):
        if not rows and name == "Виключені":
            continue
        declared = metric(met, *keys)
        chk(f"{name}: кількість рядків", declared is None or declared == len(rows),
            f"рядків {len(rows)}; у «Зведенні» {fmt(declared)}")
        codes = collections.Counter(r["code"] for r in rows)
        dups = [c for c, k in codes.items() if k > 1]
        chk(f"{name}: унікальність кодів DREAM", not dups, "усі коди унікальні" if not dups else "повтори: " + ", ".join(dups))
        names = collections.Counter(r["name"] for r in rows)
        dn = [(n, k) for n, k in names.items() if k > 1]
        chk(f"{name}: однакові назви з різними кодами", True,
            "немає" if not dn else f"{len(dn)} назв(и) повторюються; записи збережено окремо")
        chk(f"{name}: пропуски бюджету", True, f"{sum(1 for r in rows if r['budget'] is None)} записів без бюджету")

    total = sum(r["budget"] for r in included if r["budget"] is not None)
    declared_total = metric(met, "Сума бюджетів включених проєктів, грн", "Сума бюджетів карток, грн")
    chk("Сума бюджетів включених = значенню у «Зведенні»", declared_total is None or declared_total == total,
        f"рядки {fmt(total)}; «Зведення» {fmt(declared_total)}")
    ex_total = sum(r["budget"] for r in excluded if r["budget"] is not None)
    declared_ex = metric(met, "Сума бюджетів виключених, грн")
    if declared_ex is not None:
        chk("Сума бюджетів виключених = значенню у «Зведенні»", declared_ex == ex_total, f"рядки {fmt(ex_total)}; «Зведення» {fmt(declared_ex)}")
    by_sector = collections.defaultdict(lambda: [0, 0])
    for r in included:
        by_sector[r["sector"]][0] += 1
        by_sector[r["sector"]][1] += r["budget"] or 0
    chk("Сума за галузями = загальній сумі", sum(v[1] for v in by_sector.values()) == total, "звірено")
    st = summary.get("sectorTable") or []
    mism = [s["sector"] for s in st if tuple(by_sector.get(s["sector"], [None, None])) != (s["count"], s["budget"])]
    if st:
        chk("Галузева таблиця «Зведення» = розрахунку з рядків", not mism, "збігається" if not mism else "розбіжності: " + ", ".join(mism))
    und_count = sum(1 for r in included if r["communityStatus"] == "undetermined")
    for n in summary.get("notes", []):
        mm = re.search(r"Для (\d+) включен\w* запис\w* назву громади не визначено", n["text"])
        if mm:
            declared_und = int(mm.group(1))
            chk("Записи без громади = примітці «Зведення»", declared_und == und_count,
                f"у рядках {und_count}; у примітці {declared_und}")
    same = sum(1 for r in included if r["budget"] == r["activeCost"])
    chk("Бюджет і вартість активного рішення (порівняння, не підсумовування)", True,
        f"збігаються в {same} із {len(included)} включених записів")

    change_log = read_table(find_sheet(wb, r"^Зміни від бази")) or read_table(find_sheet(wb, r"^Зміни за період"))
    to_verify = read_table(find_sheet(wb, r"^Потребує перевірки"))

    modified = wb.properties.modified
    snapshot = {
        "schema": 2,
        "sourceModified": modified.strftime("%Y-%m-%d") if isinstance(modified, datetime.datetime) else None,
        "date": date,
        "sourceFile": os.path.basename(path),
        "sourceFormat": summary.get("format", "base"),
        "sourceUrl": "https://dream.gov.ua/ua/region/3098/spp",
        "importedAt": datetime.datetime.now().strftime("%Y-%m-%dT%H:%M"),
        "sheets": {"included": i_ws.title, "excluded": x_ws.title if x_ws else None},
        "summary": {
            "title": summary.get("title"),
            "notes": summary.get("notes", []),
            "links": summary.get("links", []),
            "declared": met,
            "dreamAggregateBudget": dream_aggregate,
            "sectorTable": st,
        },
        "changeLog": change_log,
        "toVerify": to_verify,
        "checks": checks,
        "issues": sorted(issues),
        "included": included,
        "excluded": excluded,
    }
    return snapshot, checks, sorted(issues)


def register(path, force=False, quiet=False):
    """Імпортує Excel, перевіряє, записує зріз, оновлює маніфест і журнал змін. Повертає (ok, повідомлення)."""
    cfg = dc.load_config()
    manifest = dc.load_manifest()
    digest = dc.sha256_file(path)
    if any(x.get("sha256") == digest for x in manifest["imports"]) and not force:
        return True, [f"{os.path.basename(path)}: вже імпортовано раніше, пропущено."]
    snapshot, checks, issues = import_file(path)
    date = snapshot["date"]
    prev_entry, prev = dc.snapshot_before(manifest, date)
    ok, msgs = dc.validate_snapshot(snapshot, None if force else prev, cfg)
    msgs = [f"{os.path.basename(path)}: {m}" for m in msgs]
    if not ok:
        return False, msgs
    rel = f"snapshots/{date}.json"
    replacing = any(s["date"] == date for s in manifest["snapshots"])
    dc.write_json_atomic(os.path.join(dc.DATA, rel), snapshot, compact=True)
    manifest["snapshots"] = [s for s in manifest["snapshots"] if s["date"] != date] + [{
        "date": date, "file": rel, "source": "excel:" + os.path.basename(path),
        "included": len(snapshot["included"]), "excluded": len(snapshot["excluded"]),
        "budgetIncluded": sum(p["budget"] for p in snapshot["included"] if p.get("budget") is not None),
    }]
    manifest["imports"] = [x for x in manifest["imports"] if x.get("file") != os.path.basename(path)] + [
        {"file": os.path.basename(path), "sha256": digest, "date": date, "importedAt": dc.now_iso()}]
    dc.save_manifest(manifest)
    entries = []
    if prev is not None:
        entries = dc.diff_snapshots(prev, snapshot, prev_entry["date"], date, "портфель (" + os.path.basename(path) + ")")
        dc.append_changelog(entries)
    msgs.append(f"{os.path.basename(path)}: зріз {date} {'оновлено' if replacing else 'додано'}; "
                f"включених {len(snapshot['included'])}, виключених {len(snapshot['excluded'])}; змін у журналі: {len(entries)}.")
    if not quiet:
        for c in checks:
            print(("  OK  " if c["ok"] else "  !!  ") + c["label"] + " — " + c["detail"])
        for i in issues:
            print("  ⚠ ", i)
    return True, msgs


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    all_ok = True
    for p in args:
        ok, msgs = register(p, force="--force" in sys.argv)
        all_ok &= ok
        for m in msgs:
            print(m)
    dc.export_csvs(dc.load_manifest())
    sys.exit(0 if all_ok else 1)
