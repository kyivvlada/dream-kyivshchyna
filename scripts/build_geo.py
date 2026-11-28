#!/usr/bin/env python3
"""
Підготовка геоданих Київської області для сайту.

Використання:
    git clone --depth 1 https://github.com/bnotezz/ua-settlements.git /tmp/ua-settlements
    python3 scripts/build_geo.py /tmp/ua-settlements

Бере з репозиторію ua-settlements (межі — HDX COD-AB Ukraine v05, OCHA, CC BY-IGO):
  * assets/maps/communities.geojson — межі територіальних громад;
  * assets/maps/districts.geojson   — межі районів;
  * assets/maps/ukraine_oblasti.geojson — контур області та міста Києва (для орієнтиру);
  * assets/kodifikator/kodifikator-*.csv — КАТОТТГ: населені пункти → громада.

Пише public/data/geo/kyiv-oblast.json. Напрям обходу кілець не змінюється: сайт сам виправляє
«вивернуті» полігони під час завантаження (див. src/lib/geo.ts). Геометрію спрощено (Дуглас — Пейкер, допуск ~100 м),
координати округлено до 4 знаків: для карти області цього досить, межі не вигадуються.
Дубльовані полігони однієї громади (той самий код КАТОТТГ) зводяться до одного:
залишається той, чия площа найближча до офіційної (поле square), інакше — найбільший.
"""
import csv, glob, json, math, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data", "geo", "kyiv-oblast.json")
OBLAST = "UA32000000000030281"
KYIV_CITY = "UA80000000000093317"
TOL = 0.0012  # градуси, ≈ 85–130 м


def dp(points, tol):
    """Спрощення ламаної Дугласа — Пейкера (ітеративно)."""
    if len(points) < 5:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]; bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = points[i]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / norm if (dx or dy) else math.hypot(px - ax, py - ay)
            if d > best:
                best, idx = d, i
        if best > tol and idx > 0:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    out = [p for p, k in zip(points, keep) if k]
    return out if len(out) >= 4 else points


def simplify_geom(g):
    polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    res = []
    for poly in polys:
        rings = []
        for ring in poly:
            r = [[round(x, 4), round(y, 4)] for x, y in dp(ring, TOL)]
            if len(r) >= 4:
                rings.append(r)
        if rings:
            res.append(rings)
    return {"type": "MultiPolygon", "coordinates": res} if len(res) > 1 else {"type": "Polygon", "coordinates": res[0]}


def area_km2(g):
    polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    total = 0.0
    for poly in polys:
        for i, ring in enumerate(poly):
            lat0 = math.radians(sum(p[1] for p in ring) / len(ring))
            s = 0.0
            for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                s += (x1 * 111.32 * math.cos(lat0)) * (y2 * 110.57) - (x2 * 111.32 * math.cos(lat0)) * (y1 * 110.57)
            total += abs(s) / 2 * (1 if i == 0 else -1)
    return total


def clean_name(n):
    n = " ".join((n or "").split())
    return n.replace(" територіальна громада", " громада")


def main(repo):
    maps = os.path.join(repo, "assets", "maps")
    comm = json.load(open(os.path.join(maps, "communities.geojson"), encoding="utf-8"))["features"]
    dist = json.load(open(os.path.join(maps, "districts.geojson"), encoding="utf-8"))["features"]
    obl = json.load(open(os.path.join(maps, "ukraine_oblasti.geojson"), encoding="utf-8"))["features"]

    districts = []
    for f in dist:
        p = f["properties"]
        if p.get("parent_katotth") == OBLAST or p.get("oblast_name") == "Київська область":
            districts.append({"id": p["katotth"], "name": p["name"], "geometry": simplify_geom(f["geometry"])})
    dname_to_id = {d["name"]: d["id"] for d in districts}

    by_id = {}
    dup_notes = []
    for f in comm:
        p = f["properties"]
        if p.get("oblast_name") != "Київська область":
            continue
        cid = p["katotth"]
        by_id.setdefault(cid, []).append(f)
    hromadas = []
    for cid, fs in by_id.items():
        official = next((f["properties"].get("square") for f in fs if f["properties"].get("square")), None)
        if len(fs) > 1:
            areas = [area_km2(f["geometry"]) for f in fs]
            pick = min(range(len(fs)), key=lambda i: abs(areas[i] - official)) if official else max(range(len(fs)), key=lambda i: areas[i])
            dup_notes.append(f"{clean_name(fs[0]['properties']['name'])} ({cid}): у джерелі {len(fs)} полігони "
                             f"({', '.join(f'{a:.0f}' for a in areas)} км²); узято той, що відповідає офіційній площі "
                             f"{official} км²." if official else "; узято найбільший.")
            f = fs[pick]
        else:
            f = fs[0]
        props = [x["properties"] for x in fs]
        get = lambda k: next((q.get(k) for q in props if q.get(k) not in (None, "")), None)
        dn = get("district_name")
        hromadas.append({
            "id": cid,
            "name": clean_name(get("name")),
            "district": dn,
            "districtId": dname_to_id.get(dn),
            "center": get("hromada_center"),
            "type": get("type"),
            "population": get("population"),
            "square": official,
            "geometry": simplify_geom(f["geometry"]),
        })
    hromadas.sort(key=lambda h: h["name"])

    context = []
    for f in obl:
        p = f["properties"]
        if p.get("katotth") in (OBLAST, KYIV_CITY):
            context.append({"id": p["katotth"], "name": p.get("name:uk") or p.get("name"), "geometry": simplify_geom(f["geometry"])})

    # КАТОТТГ: населений пункт → громада(и) в межах області
    kod = sorted(glob.glob(os.path.join(repo, "assets", "kodifikator", "kodifikator-*.csv")))[-1]
    settlements = {}
    with open(kod, encoding="utf-8-sig") as fh:
        for row in csv.reader(fh, delimiter=";"):
            if len(row) < 7 or row[0] != OBLAST or not row[3] or row[4]:
                continue
            if row[5] not in ("C", "M", "X", "T", "K"):
                continue
            settlements.setdefault(row[6].strip(), []).append(row[2])
    hids = {h["id"] for h in hromadas}
    settlements = {k: sorted(set(v)) for k, v in settlements.items() if set(v) & hids}

    try:
        commit = subprocess.run(["git", "-C", repo, "log", "-1", "--format=%cs %h"], capture_output=True, text=True).stdout.strip()
    except Exception:
        commit = ""
    out = {
        "source": {
            "boundaries": "HDX COD-AB Ukraine v05 (OCHA Ukraine), опубліковано в репозиторії ua-settlements",
            "boundariesUrl": "https://data.humdata.org/dataset/cod-ab-ukr",
            "license": "CC BY-IGO 3.0",
            "repo": "https://github.com/bnotezz/ua-settlements",
            "repoCommit": commit,
            "codifier": os.path.basename(kod),
            "builtAt": __import__("datetime").date.today().isoformat(),
            "simplification": f"Дуглас — Пейкер, допуск {TOL}°, координати до 4 знаків",
            "notes": dup_notes,
        },
        "context": context,
        "districts": districts,
        "hromadas": hromadas,
        "settlements": settlements,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"Громад: {len(hromadas)}, районів: {len(districts)}, населених пунктів у довіднику: {len(settlements)}; "
          f"файл {os.path.getsize(OUT) // 1024} КБ")
    for n in dup_notes:
        print("  ⚠", n)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
