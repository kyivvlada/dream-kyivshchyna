"""
Перевірки конвеєра даних. Запуск: python3 -m unittest discover -s scripts/tests -v

Тести працюють у тимчасовій копії теки public/data і не змінюють справжні дані.
Відповіді API в тесті — штучні тестові приклади за схемою специфікації, а не дані DREAM.
"""
import copy, http.server, json, os, shutil, sys, tempfile, threading, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import dream_common as dc
import dream_api


class TempData(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        shutil.copytree(dc.DATA, os.path.join(self.tmp, "data"))
        self.saved = {k: getattr(dc, k) for k in ("DATA", "SNAP_DIR", "API_DIR", "CSV_DIR", "MANIFEST", "STATUS", "CHANGELOG")}
        d = os.path.join(self.tmp, "data")
        dc.DATA, dc.SNAP_DIR, dc.API_DIR, dc.CSV_DIR = d, os.path.join(d, "snapshots"), os.path.join(d, "api"), os.path.join(d, "csv")
        dc.MANIFEST, dc.STATUS, dc.CHANGELOG = os.path.join(d, "manifest.json"), os.path.join(d, "status.json"), os.path.join(d, "changelog.json")

    def tearDown(self):
        for k, v in self.saved.items():
            setattr(dc, k, v)
        shutil.rmtree(self.tmp)


class DiffTests(TempData):
    def test_diff_by_code(self):
        m = dc.load_manifest()
        _, snap = dc.latest_snapshot(m)
        cur = copy.deepcopy(snap)
        removed = cur["included"].pop(0)
        cur["included"][0]["budget"] = cur["included"][0]["budget"] + 1000
        cur["included"][1]["stage"] = "Попереднє інвестиційне ТЕО" if cur["included"][1]["stage"] != "Попереднє інвестиційне ТЕО" else "Інвестиційне ТЕО"
        moved = cur["included"].pop(2)
        cur["excluded"].append(moved)
        new = copy.deepcopy(cur["included"][3]); new["code"] = "TEST-NEW-0001"
        cur["included"].append(new)
        log = dc.diff_snapshots(snap, cur, "2026-10-02", "2026-10-09", "тест")
        kinds = {(e["kind"], e.get("field")) for e in log}
        self.assertIn(("removed", None), kinds)
        self.assertIn(("added", None), kinds)
        self.assertIn(("moved_to_excluded", None), kinds)
        self.assertIn(("changed", "budget"), kinds)
        self.assertIn(("changed", "stage"), kinds)
        b = [e for e in log if e.get("field") == "budget"][0]
        self.assertEqual(b["delta"], 1000)
        self.assertEqual([e for e in log if e["kind"] == "removed"][0]["code"], removed["code"])

    def test_missing_is_not_zero(self):
        a = {"included": [{"code": "X", "name": "n", "budget": None}], "excluded": []}
        b = {"included": [{"code": "X", "name": "n", "budget": None}], "excluded": []}
        self.assertEqual(dc.diff_snapshots(a, b, "d1", "d2", "t"), [])

    def test_validation_blocks_collapse(self):
        m = dc.load_manifest()
        _, snap = dc.latest_snapshot(m)
        tiny = {"included": snap["included"][:10], "excluded": []}
        ok, msgs = dc.validate_snapshot(tiny, snap, {"maxPortfolioDropShare": 0.25})
        self.assertFalse(ok)
        self.assertTrue(any("упала" in x for x in msgs))

    def test_duplicate_codes(self):
        p = {"code": "A", "name": "x", "budget": 1}
        ok, msgs = dc.validate_snapshot({"included": [p, dict(p)], "excluded": []})
        self.assertFalse(ok)


class FakeApi(http.server.BaseHTTPRequestHandler):
    """Відповідає за схемою DREAM-PUBLIC-API: перелік і картки. Тестові значення."""
    codes = []
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/marketplace/public/dream/ideas?"):
            body = {"data": [] if "from=" in self.path else [
                {"internal": {"id": f"00000000-0000-0000-0000-00000000000{i}", "code": "DREAM-UA-" + c}, "external": {"updated": "2026-11-0%dT10:00:00Z" % (i + 1)}}
                for i, c in enumerate(self.codes)] + [{"internal": {"id": "ffffffff-0000-0000-0000-000000000000", "code": "OTHER-REGION"}, "external": {"updated": "2026-11-09T10:00:00Z"}}]}
        elif self.path.startswith("/marketplace/public/dream/ideas/"):
            body = {"updated": "2026-11-05T10:00:00Z", "status": "active", "statusDetails": "appraisal",
                    "title": [{"lang": "uk", "translation": "Тестова картка"}],
                    "approaches": [{"budget": {"budgetBreakdown": [{"amount": {"amount": 1000, "currency": "UAH"}, "period": {"startDate": "2027-01-01T00:00:00Z", "endDate": "2028-06-30T00:00:00Z"}},
                                                                   {"amount": {"amount": 5, "currency": "EUR"}}],
                                               "finance": [{"value": {"amount": 400, "currency": "UAH"}}]},
                                    "items": [{"locations": [{"gazetteer": {"scheme": "UA-CATOTTG", "identifiers": ["UA32080190000081428"]}}]}]}]}
        else:
            self.send_response(404); self.end_headers(); return
        data = json.dumps(body).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(data)


class ApiTests(TempData):
    def test_list_match_and_summarize(self):
        _, snap = dc.latest_snapshot(dc.load_manifest())
        FakeApi.codes = [p["code"] for p in snap["included"][:2]]
        srv = http.server.HTTPServer(("127.0.0.1", 0), FakeApi)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{srv.server_port}"
        try:
            items = dream_api.list_projects(base, timeout=5, retries=1, pause=0)
            self.assertEqual(len(items), 3)
            import collect
            info, msgs = collect.update_api({"apiBase": base, "timeoutSec": 5, "retries": 1}, dry=False)
            self.assertTrue(info["ok"], msgs)
            self.assertEqual(info["matched"], 2)
            latest = dc.load_json(os.path.join(dc.API_DIR, "latest.json"))
            card = latest["projects"][snap["included"][0]["code"]]
            self.assertEqual(card["budgetUAH"], 1000)        # євро не перераховуються й не додаються
            self.assertEqual(card["financeUAH"], 400)
            self.assertEqual(card["periodEnd"], "2028-06-30")
            self.assertEqual(card["status"], "active")
        finally:
            srv.shutdown()

    def test_unreachable_api_keeps_data(self):
        import collect
        before = sorted(os.listdir(dc.DATA))
        info, msgs = collect.update_api({"apiBase": "http://127.0.0.1:9", "timeoutSec": 1, "retries": 1}, dry=False)
        self.assertFalse(info["ok"])
        self.assertEqual(sorted(os.listdir(dc.DATA)), before)


if __name__ == "__main__":
    unittest.main()
