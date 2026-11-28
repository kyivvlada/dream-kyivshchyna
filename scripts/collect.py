#!/usr/bin/env python3
"""
Щотижневе оновлення даних «Проєктів Київщини».

    python3 scripts/collect.py            звичайний запуск (так його викликає GitHub Actions)
    python3 scripts/collect.py --no-api   лише імпорт нових Excel-файлів
    python3 scripts/collect.py --dry-run  нічого не записувати, лише показати, що буде

Що робить:
  1. Імпортує нові Excel-вивантаження з теки input/ (склад портфеля, бюджети, стадії) — кожен файл стає історичним зрізом.
     Уже імпортовані файли розпізнаються за контрольною сумою й пропускаються.
  2. Звертається до публічного API DREAM і для проєктів портфеля оновлює статус, етап, терміни, бюджет і фінансування за API.
     Зміни записуються в журнал (public/data/changelog.json) і окремий знімок public/data/api/<дата>.json.
  3. Оновлює CSV для завантаження з сайту і файл стану public/data/status.json (дата останнього успішного оновлення).

Захист від втрати даних:
  * будь-яка помилка (недоступний API, зламаний файл, підозріло мало проєктів) лишає попередні дані без змін;
  * зрізи й журнал лише доповнюються, нічого не видаляється; запис атомарний;
  * якщо API раптом не знаходить жодного проєкту, хоча раніше знаходив, — це вважається збоєм, дані API не перезаписуються.
"""
import glob, os, sys, traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dream_common as dc
import dream_api


def import_new_excel(dry):
    msgs, ok_all = [], True
    files = sorted(glob.glob(os.path.join(dc.INPUT_DIR, "*.xlsx")))
    files = [f for f in files if not os.path.basename(f).startswith("~$")]
    manifest = dc.load_manifest()
    known = {x.get("sha256") for x in manifest["imports"]}
    fresh = [f for f in files if dc.sha256_file(f) not in known]
    if not fresh:
        msgs.append("Нових Excel-файлів у теці input/ немає.")
        return True, msgs, 0
    if dry:
        return True, [f"Буде імпортовано: {', '.join(os.path.basename(f) for f in fresh)}"], 0
    import import_dream
    n = 0
    for f in fresh:
        try:
            ok, m = import_dream.register(f, quiet=True)
        except Exception as e:  # зламаний або незнайомий файл — пропускаємо, дані не чіпаємо
            ok, m = False, [f"{os.path.basename(f)}: не вдалося прочитати ({e})."]
        ok_all &= ok
        n += 1 if ok else 0
        msgs += m
    return ok_all, msgs, n


def update_api(cfg, dry):
    info = {"checkedAt": dc.now_iso(), "ok": False, "base": cfg.get("apiBase")}
    msgs = []
    manifest = dc.load_manifest()
    entry, snap = dc.latest_snapshot(manifest)
    if not snap:
        return info, ["API: немає зрізу портфеля, нема з чим зіставляти."]
    wanted = {dream_api.norm_code(p["code"]): p["code"] for p in snap["included"] + snap["excluded"]}
    prev = dc.load_json(os.path.join(dc.API_DIR, "latest.json"), None) or {}
    prev_map = prev.get("projects", {})
    try:
        items = dream_api.list_projects(cfg["apiBase"], timeout=cfg.get("timeoutSec", 30), retries=cfg.get("retries", 3), max_pages=cfg.get("maxPages", 500))
    except dream_api.ApiError as e:
        info["error"] = str(e)
        return info, [f"API DREAM недоступний або відповів неочікувано: {e}. Попередні дані API збережено."]
    info["listed"] = len(items)
    matched = []
    for it in items:
        code = wanted.get(dream_api.norm_code(it.get("code")))
        if code:
            matched.append({**it, "portfolioCode": code})
    info["matched"] = len(matched)
    if not matched:
        info["error"] = "у переліку API не знайдено жодного проєкту портфеля за кодом DREAM"
        if prev_map:
            return info, [f"API: отримано {len(items)} проєктів, але жодного з портфеля — схоже на збій; попередні дані API збережено."]
        return info, [f"API: отримано {len(items)} проєктів, але жодного з портфеля Київщини за кодом DREAM. "
                      "Можливо, цей API не містить проєктів ЄПП; сайт працює на даних Excel."]
    if dry:
        return {**info, "ok": True}, [f"API: знайдено {len(matched)} проєктів портфеля (сухий запуск, нічого не записано)."]
    details, errors = dream_api.fetch_details(cfg["apiBase"], matched, timeout=cfg.get("timeoutSec", 30), retries=cfg.get("retries", 3))
    info["fetched"] = len(details)
    if errors:
        info["detailErrors"] = len(errors)
        msgs.append(f"API: {len(errors)} карток не вдалося отримати; для них лишаються попередні дані.")
    merged = {**prev_map, **details}  # недоступні картки не зникають
    changes = dc.diff_api(prev_map, merged, prev.get("date"), dc.today())
    if changes or merged != prev_map:
        doc = {"date": dc.today(), "checkedAt": info["checkedAt"], "source": cfg["apiBase"], "projects": merged}
        dc.write_json_atomic(os.path.join(dc.API_DIR, f"{dc.today()}.json"), doc, compact=True)
        dc.write_json_atomic(os.path.join(dc.API_DIR, "latest.json"), doc, compact=True)
        dc.append_changelog(changes)
    else:
        prev["checkedAt"] = info["checkedAt"]
        dc.write_json_atomic(os.path.join(dc.API_DIR, "latest.json"), prev, compact=True)
    info["ok"] = True
    msgs.append(f"API: знайдено {len(matched)} проєктів портфеля, отримано карток: {len(details)}; змін у журналі: {len(changes)}.")
    return info, msgs


def main():
    dry = "--dry-run" in sys.argv
    cfg = dc.load_config()
    messages, success = [], True
    try:
        ok, m, n_imported = import_new_excel(dry)
        messages += m
        success &= ok
        api_info = None
        if "--no-api" not in sys.argv and cfg.get("apiEnabled", True):
            api_info, m = update_api(cfg, dry)
            messages += m
        if not dry:
            dc.export_csvs(dc.load_manifest())
    except Exception as e:
        success = False
        messages.append(f"Непередбачена помилка: {e}. Дані не змінено.")
        traceback.print_exc()
        api_info = None
    for m in messages:
        print(m)
    if dry:
        return 0
    api_ok = api_info is None or api_info.get("ok")
    result = "ok" if success and api_ok else ("partial" if success else "error")
    dc.write_status(result, messages, api_info, success=success)
    # Код виходу 0 навіть при недоступному API: сайт має публікуватися з останніми перевіреними даними.
    return 0 if success else 1


if __name__ == "__main__":
    sys.exit(main())
