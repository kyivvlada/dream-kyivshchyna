"""
Спільні функції конвеєра даних: шляхи, безпечний запис, маніфест, порівняння, журнал змін, CSV, статус.

Принципи:
  * нічого не видаляємо: історичні зрізи лише додаються;
  * запис атомарний (тимчасовий файл → перейменування), тож обірваний запуск не псує дані;
  * відсутні значення лишаються null — ніколи не перетворюються на 0;
  * будь-яка помилка лишає попередні дані без змін і записується в status.json.
"""
import csv, datetime, hashlib, io, json, os, re, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "public", "data")
SNAP_DIR = os.path.join(DATA, "snapshots")
API_DIR = os.path.join(DATA, "api")
CSV_DIR = os.path.join(DATA, "csv")
INPUT_DIR = os.path.join(ROOT, "input")
MANIFEST = os.path.join(DATA, "manifest.json")
STATUS = os.path.join(DATA, "status.json")
CHANGELOG = os.path.join(DATA, "changelog.json")
CONFIG = os.path.join(ROOT, "scripts", "config.json")


def now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def today() -> str:
    return datetime.date.today().isoformat()


def load_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return default


def write_json_atomic(path, obj, compact=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        if compact:
            json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(obj, fh, ensure_ascii=False, indent=1)
    # перевіряємо, що файл читається, перш ніж замінити старий
    with open(tmp, encoding="utf-8") as fh:
        json.load(fh)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def write_text_atomic(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def sha256_file(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_config():
    return load_json(CONFIG, {})


# ───────── маніфест ─────────
def load_manifest():
    m = load_json(MANIFEST, None) or {}
    m.setdefault("snapshots", [])
    m.setdefault("imports", [])
    m.setdefault("geo", "geo/kyiv-oblast.json")
    return m


def save_manifest(m):
    m["snapshots"] = sorted(m["snapshots"], key=lambda s: s["date"])
    write_json_atomic(MANIFEST, m)


def latest_snapshot(m):
    if not m["snapshots"]:
        return None, None
    entry = m["snapshots"][-1]
    return entry, load_json(os.path.join(DATA, entry["file"]))


def snapshot_before(m, date):
    prev = [s for s in m["snapshots"] if s["date"] < date]
    if not prev:
        return None, None
    entry = prev[-1]
    return entry, load_json(os.path.join(DATA, entry["file"]))


# ───────── перевірка зрізу ─────────
def validate_snapshot(snap, previous=None, cfg=None):
    """Повертає (ok, перелік повідомлень). Зріз із помилками не записується."""
    cfg = cfg or {}
    errors, notes = [], []
    inc = snap.get("included") or []
    exc = snap.get("excluded") or []
    if not inc:
        errors.append("У зрізі немає жодного включеного проєкту.")
    codes = [p.get("code") for p in inc + exc]
    if any(not c for c in codes):
        errors.append("Є записи без коду DREAM.")
    dup = sorted({c for c in codes if c and codes.count(c) > 1})
    if dup:
        errors.append("Повторювані коди DREAM: " + ", ".join(dup[:10]))
    for p in inc:
        if not p.get("name"):
            errors.append(f"{p.get('code')}: немає назви.")
            break
    if previous and previous.get("included"):
        before, after = len(previous["included"]), len(inc)
        max_drop = float(cfg.get("maxPortfolioDropShare", 0.25))
        if before and (before - after) / before > max_drop:
            errors.append(
                f"Кількість включених проєктів упала з {before} до {after} (більше ніж на {int(max_drop * 100)}%). "
                "Схоже на неповне завантаження; зріз не записано. Якщо це справжня зміна, запустіть імпорт із --force."
            )
    missing_budget = sum(1 for p in inc if p.get("budget") is None)
    if missing_budget:
        notes.append(f"{missing_budget} включених записів без бюджету (лишаються порожніми, не нулями).")
    return (not errors), errors + notes


# ───────── порівняння за кодами DREAM ─────────
CORE_FIELDS = [
    ("name", "Назва"), ("sector", "Галузь"), ("subsector", "Підсектор"), ("communityRaw", "Громада"),
    ("territory", "Територія"), ("initiator", "Ініціатор"), ("budget", "Бюджет проєкту, грн"),
    ("activeCost", "Вартість активного рішення, грн"), ("stage", "Стадія підготовки"),
    ("funded", "Забезпечене фінансування, грн"), ("need", "Потреба у фінансуванні, грн"),
    ("updated", "Дата оновлення запису DREAM"),
]
API_FIELDS = [
    ("status", "Статус (API)"), ("statusDetails", "Етап (API)"), ("periodStart", "Початок реалізації (API)"),
    ("periodEnd", "Завершення реалізації (API)"), ("budgetUAH", "Бюджет за API, грн"),
    ("financeUAH", "Джерела фінансування за API, грн"), ("updated", "Оновлення картки (API)"),
]


def _num_delta(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return b - a
    return None


def diff_snapshots(prev, cur, prev_date, cur_date, source):
    """Журнал змін між двома зрізами портфеля: нові, вилучені, переміщені, змінені поля."""
    out = []
    def index(s):
        d = {}
        for p in s.get("included", []):
            d[p["code"]] = (p, True)
        for p in s.get("excluded", []):
            d[p["code"]] = (p, False)
        return d
    a, b = index(prev), index(cur)
    base = {"date": cur_date, "prevDate": prev_date, "source": source}
    for code, (p, inc) in b.items():
        if code not in a:
            out.append({**base, "code": code, "name": p.get("name"), "kind": "added" if inc else "added_excluded"})
            continue
        q, qinc = a[code]
        if qinc and not inc:
            out.append({**base, "code": code, "name": p.get("name"), "kind": "moved_to_excluded"})
        elif not qinc and inc:
            out.append({**base, "code": code, "name": p.get("name"), "kind": "returned"})
        for key, label in CORE_FIELDS:
            before, after = q.get(key), p.get(key)
            if before != after and not (before in (None, "") and after in (None, "")):
                out.append({**base, "code": code, "name": p.get("name"), "kind": "changed", "field": key, "fieldLabel": label,
                            "before": before, "after": after, "delta": _num_delta(before, after)})
    for code, (q, qinc) in a.items():
        if code not in b:
            out.append({**base, "code": code, "name": q.get("name"), "kind": "removed" if qinc else "removed_excluded"})
    return out


def diff_api(prev_map, cur_map, prev_date, cur_date):
    out = []
    base = {"date": cur_date, "prevDate": prev_date, "source": "API DREAM"}
    for code, cur in cur_map.items():
        prev = prev_map.get(code)
        if prev is None:
            continue  # перша поява даних API — не зміна проєкту
        for key, label in API_FIELDS:
            before, after = prev.get(key), cur.get(key)
            if before != after and not (before in (None, "") and after in (None, "")):
                out.append({**base, "code": code, "name": cur.get("title"), "kind": "changed", "field": "api." + key,
                            "fieldLabel": label, "before": before, "after": after, "delta": _num_delta(before, after)})
    return out


def append_changelog(entries):
    if not entries:
        return 0
    log = load_json(CHANGELOG, None) or {"entries": []}
    seen = {json.dumps(e, sort_keys=True, ensure_ascii=False) for e in log["entries"]}
    added = 0
    for e in entries:
        k = json.dumps(e, sort_keys=True, ensure_ascii=False)
        if k not in seen:
            log["entries"].append(e)
            seen.add(k)
            added += 1
    log["entries"].sort(key=lambda e: (e["date"], e["code"], e.get("field") or ""))
    log["updatedAt"] = now_iso()
    write_json_atomic(CHANGELOG, log)
    return added


# ───────── CSV для завантаження з сайту ─────────
CSV_COLUMNS = [
    ("Код DREAM", lambda p, a: p.get("code")), ("Назва проєкту", lambda p, a: p.get("name")),
    ("Галузь", lambda p, a: p.get("sector")), ("Підсектор", lambda p, a: p.get("subsector")),
    ("Громада (як у джерелі)", lambda p, a: p.get("communityRaw")), ("Територія", lambda p, a: p.get("territory")),
    ("Ініціатор", lambda p, a: p.get("initiator")), ("Бюджет проєкту, грн", lambda p, a: p.get("budget")),
    ("Вартість активного рішення, грн", lambda p, a: p.get("activeCost")), ("Стадія підготовки", lambda p, a: p.get("stage")),
    ("Входження до ЄПП", lambda p, a: p.get("portfolio")), ("Посилання на картку", lambda p, a: p.get("url")),
    ("Статус (API)", lambda p, a: (a or {}).get("status")), ("Етап (API)", lambda p, a: (a or {}).get("statusDetails")),
    ("Початок реалізації (API)", lambda p, a: (a or {}).get("periodStart")), ("Завершення реалізації (API)", lambda p, a: (a or {}).get("periodEnd")),
]


def write_csv(path, rows, api_map=None):
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    w.writerow([c for c, _ in CSV_COLUMNS])
    for p in rows:
        a = (api_map or {}).get(p.get("code"))
        w.writerow(["" if f(p, a) is None else f(p, a) for _, f in CSV_COLUMNS])
    write_text_atomic(path, "﻿" + buf.getvalue())


def export_csvs(manifest):
    entry, snap = latest_snapshot(manifest)
    if not snap:
        return []
    api = (load_json(os.path.join(API_DIR, "latest.json"), {}) or {}).get("projects", {})
    write_csv(os.path.join(CSV_DIR, "portfolio_included_latest.csv"), snap["included"], api)
    write_csv(os.path.join(CSV_DIR, "portfolio_excluded_latest.csv"), snap["excluded"], api)
    log = load_json(CHANGELOG, {"entries": []})
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    w.writerow(["Дата", "Попередня дата", "Джерело", "Код DREAM", "Назва", "Подія", "Поле", "Було", "Стало", "Різниця"])
    for e in log["entries"]:
        w.writerow([e.get("date"), e.get("prevDate"), e.get("source"), e.get("code"), e.get("name"), e.get("kind"),
                    e.get("fieldLabel") or "", "" if e.get("before") is None else e.get("before"),
                    "" if e.get("after") is None else e.get("after"), "" if e.get("delta") is None else e.get("delta")])
    write_text_atomic(os.path.join(CSV_DIR, "changelog.csv"), "﻿" + buf.getvalue())
    return ["portfolio_included_latest.csv", "portfolio_excluded_latest.csv", "changelog.csv"]


# ───────── статус для сайту ─────────
def write_status(result, messages, api_info=None, success=True):
    st = load_json(STATUS, None) or {}
    st["lastAttempt"] = now_iso()
    st["lastResult"] = result
    st["messages"] = messages
    if success:
        st["lastSuccess"] = st["lastAttempt"]
    if api_info is not None:
        last_ok = (st.get("api") or {}).get("lastOk")
        st["api"] = {**api_info, "lastOk": api_info["checkedAt"] if api_info.get("ok") else last_ok}
    write_json_atomic(STATUS, st)
