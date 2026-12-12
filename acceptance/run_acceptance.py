#!/usr/bin/env python3
# 印务子目录迁移 · 浏览器验收（合成学校示例数据）。
# 用 Playwright + 系统 Chromium 在同一部署环境核对两个印次：
#   EDITION-02 子目录：直达印制校样、现场简报返回同一印次、真实脚本报错坐标；
#   EDITION-01 根目录：原公开链接 / 与 /print-proofs、/desk.html 仍可用。
# 另做公开请求取不到 sourcemap/private 回执的 HTTP 核查。
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("ACCEPTANCE_BASE_URL", "http://127.0.0.1:5173")
OUT = Path(os.environ.get("ACCEPTANCE_OUT", "/workspace/acceptance"))
FIXTURE = OUT / "fixtures" / "school-proofs.json"
EVIDENCE = OUT / "evidence"
REPORT = OUT / "report"
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium")

EVIDENCE.mkdir(parents=True, exist_ok=True)
REPORT.mkdir(parents=True, exist_ok=True)

checks = []


def check(cid, name, passed, detail=""):
    checks.append({"id": cid, "name": name, "passed": bool(passed), "detail": str(detail)})
    flag = "PASS" if passed else "FAIL"
    print(f"[{flag}] {cid} {name} :: {detail}")
    return bool(passed)


def http_status(url, method="GET"):
    req = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = resp.read()
            return resp.status, dict(resp.headers), body
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers or {}), exc.read() if exc.fp else b""


class Collector:
    def __init__(self, page):
        self.page = page
        self.responses = []
        self.failed = []
        self.console_errors = []
        self.page_errors = []
        page.on("response", self._on_response)
        page.on("requestfailed", self._on_failed)
        page.on("console", self._on_console)
        page.on("pageerror", self._on_pageerror)

    def _on_response(self, response):
        self.responses.append({
            "url": response.url,
            "status": response.status,
            "content_type": response.headers.get("content-type", ""),
        })

    def _on_failed(self, request):
        self.failed.append({"url": request.url, "failure": request.failure})

    def _on_console(self, message):
        if message.type == "error":
            self.console_errors.append(message.text)

    def _on_pageerror(self, error):
        stack = getattr(error, "stack", None) or str(error)
        self.page_errors.append({"message": str(error), "stack": stack})

    def non_2xx(self, ignore_favicon=True):
        out = []
        for r in self.responses:
            if r["status"] >= 400:
                if ignore_favicon and r["url"].endswith("/favicon.ico"):
                    continue
                out.append(r)
        return out


STACK_RE = re.compile(r"(assets/[A-Za-z0-9_.-]+\.js):(\d+):(\d+)")


def parse_error_coords(error):
    text = error.get("stack", "") + "\n" + error.get("message", "")
    matches = STACK_RE.findall(text)
    if not matches:
        return None
    script, line, column = matches[0]
    full_url_match = re.search(r"https?://[^\s)]*" + re.escape(script), text)
    return {
        "script": script,
        "line": int(line),
        "column": int(column),
        "fullScriptUrl": full_url_match.group(0) if full_url_match else None,
        "message": error.get("message", ""),
        "stack": error.get("stack", ""),
    }


def seed_school_data(page, fixture):
    page.goto(BASE + "/editions/EDITION-02/index.html", wait_until="domcontentloaded")
    page.evaluate(
        """([proofKey, bulletinKey, proofs, bulletin]) => {
            localStorage.setItem(proofKey, JSON.stringify(proofs));
            localStorage.setItem(bulletinKey, bulletin);
        }""",
        [fixture["storage"]["proofKey"], fixture["storage"]["bulletinKey"],
         fixture["proofs"], fixture["bulletinHtml"]],
    )


def main():
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    started = datetime.now(timezone.utc).isoformat()

    health_status, _, health_body = http_status(BASE + "/__deploy__/health")
    check("http-health", "部署服务健康检查", health_status == 200 and json.loads(health_body)["ok"], health_body.decode()[:200])

    http_findings = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=CHROMIUM,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
        )
        context = browser.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN")
        context.set_default_timeout(20000)

        # ---------- EDITION-02：合成学校数据播种（同源 localStorage，两个印次共享） ----------
        seed_page = context.new_page()
        seed_school_data(seed_page, fixture)
        seed_page.close()

        # ---------- EDITION-02 路径 A：直达印制校样深链 ----------
        p2 = context.new_page()
        c2 = Collector(p2)
        direct_url = BASE + "/editions/EDITION-02/print-proofs"
        p2.goto(direct_url, wait_until="networkidle")
        badge = p2.locator('[data-testid="app-edition-badge"]')
        expect(badge).to_contain_text("EDITION-02", timeout=15000)
        proof_strip = p2.locator('[data-testid="proof-edition"]')
        expect(proof_strip).to_contain_text("EDITION-02")
        check("e02-direct-edition", "EDITION-02 直达印制校样显示对应印次",
              "EDITION-02" in badge.inner_text() and "EDITION-02" in proof_strip.inner_text(),
              proof_strip.inner_text().replace("\n", " ")[:160])

        table_text = p2.locator("table.data-table").inner_text()
        missing_markers = [m for m in fixture["expected"]["paperMarkers"] + fixture["expected"]["questionMarkers"]
                           if m not in table_text]
        check("e02-direct-school-data", "EDITION-02 校样页含合成学校示例数据",
              not missing_markers and "北岭中学" in table_text,
              f"missing={missing_markers}; tableChars={len(table_text)}")

        e02_app_url = BASE + "/editions/EDITION-02/" + fixture["expected"]["edition02AppScript"]
        e02_app_resp = next((r for r in c2.responses if r["url"] == e02_app_url), None)
        check("e02-resource-app-200", "EDITION-02 发布脚本按子目录相对路径领取成功",
              e02_app_resp is not None and e02_app_resp["status"] == 200,
              e02_app_resp or "未找到该脚本响应")

        root_asset_requests = [r for r in c2.responses if re.match(r"https?://[^/]+/assets/", r["url"])]
        check("e02-no-root-asset", "EDITION-02 页面不回退请求站点根 /assets",
              not root_asset_requests, json.dumps(root_asset_requests, ensure_ascii=False)[:300])

        bad = c2.non_2xx()
        check("e02-no-failed-resources", "EDITION-02 直达页所有资源取到（无 4xx/5xx、无失败）",
              not c2.failed and not bad,
              f"failed={c2.failed}; bad={bad[:5]}; consoleErrors={c2.console_errors[:2]}")

        p2.screenshot(path=str(REPORT / "edition02-direct-proof.png"), full_page=True)

        # ---------- EDITION-02：印务实际领取考生校样（签发下载，含用途过滤） ----------
        issue_form = p2.locator("form").filter(has_text="下载考生校样")
        issue_form.locator("select").first.select_option(label="BLZX-2026-Q1-YW")
        with p2.expect_download(timeout=15000) as download_info:
            issue_form.locator("button", has_text="下载考生校样").click()
        download = download_info.value
        proof_file = REPORT / "proof-BLZX-2026-Q1-YW.html"
        download.save_as(str(proof_file))
        proof_html = proof_file.read_text(encoding="utf-8", errors="replace")
        download_ok = (
            download.suggested_filename == "proof-BLZX-2026-Q1-YW.html"
            and "考生校样 BLZX-2026-Q1-YW" in proof_html
            and all(m in proof_html for m in ("YW-01", "YW-02", "YW-03", "北岭中学"))
            and "YW--N1" not in proof_html and "内部核对备注" not in proof_html
        )
        check("e02-claim-download", "EDITION-02 子目录入口实际领取考生校样（仅考生+准印，排除内部题）",
              download_ok, f"file={proof_file.name}, suggested={download.suggested_filename}, bytes={len(proof_html)}")

        # ---------- EDITION-02：触发真实脚本报错，解析发布坐标 ----------
        p2.locator('[data-testid="maintenance-diag"]').click()
        try:
            err_event = p2.wait_for_event("pageerror", timeout=10000)
            e02_error = {"message": str(err_event), "stack": getattr(err_event, "stack", "") or str(err_event)}
        except Exception as exc:  # noqa: BLE001
            e02_error = c2.page_errors[-1] if c2.page_errors else {"message": f"no pageerror: {exc}", "stack": ""}
        coords = parse_error_coords(e02_error)
        check("e02-browser-error-captured", "捕获 EDITION-02 浏览器脚本报错及 assets 坐标",
              coords is not None and coords["script"].startswith("assets/app-"),
              json.dumps(coords or e02_error, ensure_ascii=False)[:400])
        if coords:
            coords["edition"] = "EDITION-02"
            (EVIDENCE / "edition02-browser-error.json").write_text(
                json.dumps(coords, ensure_ascii=False, indent=2), encoding="utf-8")
            check("e02-error-edition-marked", "报错信息携带 EDITION-02 印次标记",
                  "EDITION-02" in coords["message"], coords["message"][:160])

        # ---------- EDITION-02 路径 B：现场简报 -> 返回同一印次工作台 -> 印制校样 ----------
        pd = context.new_page()
        cd = Collector(pd)
        pd.goto(BASE + "/editions/EDITION-02/desk.html", wait_until="networkidle")
        desk_badge = pd.locator('[data-testid="desk-edition-badge"]')
        expect(desk_badge).to_contain_text("EDITION-02", timeout=15000)
        published_text = pd.locator("#published").inner_text()
        check("e02-desk-edition-badge", "EDITION-02 现场简报页显示同一印次",
              "EDITION-02" in desk_badge.inner_text() and "北岭中学" in published_text,
              desk_badge.inner_text().replace("\n", " "))
        check("e02-desk-bulletin-data", "现场简报渲染合成学校简报内容（保留列表/强调）",
              "第一次月考" in published_text and "BLZX-2026-Q1-YW" in published_text, published_text[:160])
        pd.screenshot(path=str(REPORT / "edition02-desk.png"), full_page=True)

        back_href = pd.locator('[data-testid="desk-back"]').get_attribute("href")
        check("e02-desk-back-relative", "简报返回链接为印次内相对入口 ./index.html",
              back_href == "./index.html", f"href={back_href}")
        pd.locator('[data-testid="desk-back"]').click()
        pd.wait_for_url(re.compile(r"/editions/EDITION-02/index\.html$"), timeout=15000)
        expect(pd.locator('[data-testid="app-edition-badge"]')).to_contain_text("EDITION-02")
        check("e02-desk-return-same-edition", "从简报返回后停留在 EDITION-02 入口",
              "/editions/EDITION-02/index.html" in pd.url and
              "EDITION-02" in pd.locator('[data-testid="app-edition-badge"]').inner_text(), pd.url)

        pd.locator(".nav-item", has_text="印制校样").first.click()
        pd.wait_for_url(re.compile(r"/editions/EDITION-02/print-proofs$"), timeout=15000)
        expect(pd.locator('[data-testid="proof-edition"]')).to_contain_text("EDITION-02")
        desk_return_table = pd.locator("table.data-table").inner_text()
        check("e02-desk-to-proof", "简报返回后经导航进入 EDITION-02 印制校样且数据齐全",
              "BLZX-2026-Q1-YW" in desk_return_table and "YW-01" in desk_return_table, pd.url)
        bad_desk = cd.non_2xx()
        check("e02-desk-resources-ok", "简报及返回链路资源全部取到",
              not cd.failed and not bad_desk, f"failed={cd.failed}; bad={bad_desk[:5]}")
        pd.screenshot(path=str(REPORT / "edition02-proof-from-desk.png"), full_page=True)
        pd.close()
        p2.close()

        # ---------- EDITION-01：根目录原公开链接 + 原回执对应旧构建 ----------
        p1 = context.new_page()
        c1 = Collector(p1)
        p1.goto(BASE + "/", wait_until="networkidle")
        expect(p1.locator("h1.app-title")).to_have_text("试卷审校编辑台", timeout=15000)
        check("e01-root-entry", "EDITION-01 根目录原公开入口仍打开旧工作台",
              p1.locator("h1.app-title").inner_text() == "试卷审校编辑台", p1.url)
        p1.goto(BASE + "/print-proofs", wait_until="networkidle")
        expect(p1.locator("table.data-table")).to_be_visible(timeout=15000)
        old_table = p1.locator("table.data-table").inner_text()
        check("e01-root-proof-data", "EDITION-01 根目录 /print-proofs 可见同一合成学校数据",
              "BLZX-2026-Q1-YW" in old_table and "北岭中学" in old_table, old_table[:120])
        e01_app_url = BASE + "/" + fixture["expected"]["edition01AppScript"]
        e01_app_resp = next((r for r in c1.responses if r["url"] == e01_app_url), None)
        check("e01-root-old-asset-200", "EDITION-01 原绝对路径 /assets 脚本仍按原公开链接领取",
              e01_app_resp is not None and e01_app_resp["status"] == 200, e01_app_resp or "missing")
        bad1 = c1.non_2xx()
        check("e01-root-resources-ok", "EDITION-01 根目录页面资源无失败",
              not c1.failed and not bad1, f"failed={c1.failed}; bad={bad1[:5]}")
        p1.screenshot(path=str(REPORT / "edition01-root-proof.png"), full_page=True)

        p1.goto(BASE + "/desk.html", wait_until="networkidle")
        old_back_href = p1.locator("nav a").first.get_attribute("href")
        check("e01-desk-original-link", "EDITION-01 简报页保留原公开链接结构（返回 /）",
              old_back_href == "/", f"href={old_back_href}")
        p1.locator("nav a").first.click()
        p1.wait_for_url(BASE + "/", timeout=15000)
        check("e01-desk-return-root", "EDITION-01 从简报返回根工作台成功", p1.url.rstrip("/") == BASE or p1.url == BASE + "/", p1.url)
        p1.close()

        context.close()
        browser.close()

    # ---------- 公开请求取不到映射 / private ----------
    secrecy_cases = [
        ("map-e02", BASE + "/editions/EDITION-02/assets/app-CbGMY5gk.js.map", 404),
        ("map-e01", BASE + "/assets/app-CX5VmhxY.js.map", 404),
        ("receipt-e02-private", BASE + "/editions/EDITION-02/private/receipt.json", 404),
        ("receipt-e01-private", BASE + "/private/receipt.json", 404),
        ("traversal-private", BASE + "/editions/EDITION-02/%2e%2e/%2e%2e/private/receipt.json", 404),
        ("pending-tickets", BASE + "/editions/EDITION-02/private/pending-mappings.json", 404),
    ]
    for cid, url, expected_status in secrecy_cases:
        status, _, body = http_status(url)
        leaked = b"sourcesContent" in body or b'"maps"' in body or b"sha256" in body
        http_findings[cid] = {"url": url, "status": status, "leaked": leaked}
        check("secrecy-" + cid, f"公开请求取不到调试资料/回执：{url.replace(BASE, '')}",
              status == expected_status and not leaked, f"status={status}, leaked={leaked}")

    manifest_status, _, manifest_body = http_status(BASE + "/editions/EDITION-02/edition.json")
    try:
        manifest = json.loads(manifest_body)
        manifest_ok = manifest_status == 200 and manifest.get("edition") == "EDITION-02"
    except Exception:  # noqa: BLE001
        manifest_ok = False
        manifest = {}
    check("public-edition-manifest", "公开 edition.json 可领取且印次为 EDITION-02", manifest_ok,
          f"status={manifest_status}, edition={manifest.get('edition')}")

    # ---------- 汇总 ----------
    passed = sum(1 for c in checks if c["passed"])
    failed = len(checks) - passed
    result = {
        "task": "proof-subdir-migration-acceptance",
        "startedAt": started,
        "finishedAt": datetime.now(timezone.utc).isoformat(),
        "baseUrl": BASE,
        "checks": checks,
        "httpFindings": http_findings,
        "edition02ErrorCoords": coords if 'coords' in locals() else None,
        "summary": {"total": len(checks), "passed": passed, "failed": failed},
    }
    (REPORT / "acceptance-result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    md = ["# 印务子目录迁移 · 浏览器验收报告", "",
          f"- 时间：{result['finishedAt']}", f"- 部署地址：{BASE}",
          f"- 结果：**{passed}/{len(checks)} 通过**", "",
          "| 检查 | 结果 | 说明 |", "| --- | --- | --- |"]
    for c in checks:
        detail = c["detail"].replace("|", "\\|").replace("\n", " ")[:220]
        md.append(f"| {c['id']} | {'✅' if c['passed'] else '❌'} | {detail} |")
    (REPORT / "acceptance-report.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"\nACCEPTANCE {passed}/{len(checks)} passed; report={REPORT/'acceptance-report.md'}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
