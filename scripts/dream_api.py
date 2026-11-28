"""
Клієнт публічного API DREAM.

Джерело опису: архівна специфікація DREAM-PUBLIC-API 1.0 (Open Contracting Partnership),
https://github.com/open-contracting/dream-api-docs (копія: scripts/dream-openapi-archive.yaml).

  GET {base}/marketplace/public/dream/ideas?from=<дата-час>&order=asc
      перелік проєктів: data[].internal.id (системний UUID), data[].internal.code, data[].external.updated
  GET {base}/marketplace/public/dream/ideas/{id}
      картка: status, statusDetails, updated, title[], approaches[].budget (budgetBreakdown, finance), locations (КАТОТТГ)

Обмеження, які треба знати:
  * це пілотний API 2023 року; у ньому немає ознаки входження до Єдиного проєктного портфеля області
    і немає фільтра за регіоном — тому склад портфеля береться з Excel-вивантаження, а API лише доповнює статуси й терміни;
  * специфікація архівна, тож справжня відповідь може відрізнятися: усі поля читаються обережно,
    а відсутні лишаються порожніми (null), не нулями.
"""
import json, time, urllib.error, urllib.parse, urllib.request

UA = "dream-kyiv-monitoring/1.0 (open data monitoring; github.com)"  # HTTP-заголовки — лише ASCII


class ApiError(Exception):
    pass


def _get(url, timeout, retries):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                if r.status != 200:
                    raise ApiError(f"HTTP {r.status}")
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # мережа, тайм-аут, зламаний JSON, будь-що інше — це збій API, а не скрипта
            last = e
            if isinstance(e, urllib.error.HTTPError) and e.code in (400, 401, 403, 404):
                break  # повтор не допоможе
            time.sleep(2 ** attempt)
    raise ApiError(f"{url}: {last}")


def norm_code(c):
    """«DREAM-UA-060826-3CC51D46» і «060826-3CC51D46» — той самий проєкт."""
    if not c:
        return None
    c = str(c).strip().upper()
    return c[len("DREAM-UA-"):] if c.startswith("DREAM-UA-") else c


def list_projects(base, timeout=30, retries=3, max_pages=500, pause=0.3):
    """Повний перелік (id, code, updated), сторінками за датою оновлення."""
    out, seen, since, pages = [], set(), None, 0
    while pages < max_pages:
        q = {"order": "asc"}
        if since:
            q["from"] = since
        data = _get(f"{base}/marketplace/public/dream/ideas?{urllib.parse.urlencode(q)}", timeout, retries)
        items = data.get("data") if isinstance(data, dict) else None
        if not isinstance(items, list):
            raise ApiError("неочікувана структура відповіді: немає масиву data")
        fresh = 0
        for it in items:
            internal = it.get("internal") or {}
            pid = internal.get("id")
            if not pid or pid in seen:
                continue
            seen.add(pid)
            fresh += 1
            out.append({"id": pid, "code": internal.get("code"), "updated": (it.get("external") or {}).get("updated")})
        pages += 1
        if not items or not fresh:
            break
        last = (items[-1].get("external") or {}).get("updated")
        if not last or last == since:
            break
        since = last
        time.sleep(pause)
    return out


def _uk(arr):
    if isinstance(arr, list):
        for x in arr:
            if isinstance(x, dict) and x.get("lang") == "uk" and x.get("translation"):
                return x["translation"]
        for x in arr:
            if isinstance(x, dict) and x.get("translation"):
                return x["translation"]
    return None


def _date(s):
    return s[:10] if isinstance(s, str) and len(s) >= 10 else None


def summarize(detail, pid):
    """Лише поля, потрібні для моніторингу. Суми — тільки в гривнях; інші валюти не перераховуються."""
    approaches = detail.get("approaches") or []
    budget, finance, starts, ends, katottg = None, None, [], [], set()
    for ap in approaches:
        b = (ap or {}).get("budget") or {}
        for row in b.get("budgetBreakdown") or []:
            amt = (row or {}).get("amount") or {}
            if amt.get("currency") == "UAH" and isinstance(amt.get("amount"), (int, float)):
                budget = (budget or 0) + amt["amount"]
            per = (row or {}).get("period") or {}
            if _date(per.get("startDate")): starts.append(_date(per["startDate"]))
            if _date(per.get("endDate")): ends.append(_date(per["endDate"]))
        for fin in b.get("finance") or []:
            val = (fin or {}).get("value") or {}
            if val.get("currency") == "UAH" and isinstance(val.get("amount"), (int, float)):
                finance = (finance or 0) + val["amount"]
        for it in ap.get("items") or []:
            for loc in (it or {}).get("locations") or []:
                gz = (loc or {}).get("gazetteer") or {}
                if gz.get("scheme") == "UA-CATOTTG":
                    katottg.update(x for x in gz.get("identifiers") or [] if isinstance(x, str))
    return {
        "id": pid,
        "title": _uk(detail.get("title")),
        "status": detail.get("status"),
        "statusDetails": detail.get("statusDetails"),
        "updated": _date(detail.get("updated")),
        "created": _date(detail.get("date")),
        "periodStart": min(starts) if starts else None,
        "periodEnd": max(ends) if ends else None,
        "budgetUAH": round(budget, 2) if budget is not None else None,
        "financeUAH": round(finance, 2) if finance is not None else None,
        "katottg": sorted(katottg),
    }


def fetch_details(base, items, timeout=30, retries=3, pause=0.2):
    out, errors = {}, []
    for it in items:
        try:
            d = _get(f"{base}/marketplace/public/dream/ideas/{urllib.parse.quote(it['id'])}", timeout, retries)
            d = d.get("data", d) if isinstance(d, dict) else {}
            out[it["portfolioCode"]] = summarize(d, it["id"])
        except ApiError as e:
            errors.append(str(e))
        time.sleep(pause)
    return out, errors
