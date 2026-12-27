"""Headless Chromium WebGL2 smoke test for the built dist/ bundle.

Run via:
  uv run --with playwright python scripts/smoke.py
  uv run --with playwright python scripts/smoke.py --software
"""

from __future__ import annotations

import argparse
import functools
import http.server
import pathlib
import sys
import threading
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def start_dist_server(dist_dir: pathlib.Path) -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(QuietHandler, directory=str(dist_dir))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{port}"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def check_cv_endpoint(base_url: str) -> int:
    with urllib.request.urlopen(f"{base_url}/cv.pdf", timeout=5) as resp:
        body = resp.read()
        require(
            resp.status == 200 and len(body) > 0,
            f"/cv.pdf returned status={resp.status}, bytes={len(body)}",
        )
        return len(body)


def run_viewport_check(
    browser,
    base_url: str,
    label: str,
    width: int,
    height: int,
    *,
    sweep_orbit: bool,
) -> None:
    console_errors: list[str] = []
    page_errors: list[str] = []

    context = browser.new_context(viewport={"width": width, "height": height})
    try:
        page = context.new_page()
        page.on(
            "console",
            lambda msg: console_errors.append(msg.text)
            if msg.type == "error" or "THREE.WebGLProgram" in msg.text
            else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.goto(base_url, wait_until="domcontentloaded", timeout=15000)
        page.wait_for_function(
            """() => {
                const el = document.getElementById('app-loader');
                return !el || el.classList.contains('is-ready');
            }""",
            timeout=15000,
        )
        page.wait_for_timeout(400)

        metrics = page.evaluate(
            """() => {
                const canvas = document.getElementById('scene-canvas');
                const fallback = document.getElementById('webgl-fallback');
                return {
                    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
                    overflowY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
                    canvasW: canvas ? canvas.width : 0,
                    canvasH: canvas ? canvas.height : 0,
                    fallbackHidden: fallback ? fallback.hidden : false,
                    lang: document.documentElement.lang,
                };
            }"""
        )
        require(metrics["canvasW"] > 0 and metrics["canvasH"] > 0, f"{label}: zero canvas {metrics}")
        require(metrics["fallbackHidden"], f"{label}: WebGL fallback visible")
        require(metrics["overflowX"] == 0, f"{label}: horizontal overflow {metrics['overflowX']}px")
        require(metrics["overflowY"] == 0, f"{label}: vertical overflow {metrics['overflowY']}px")

        if sweep_orbit:
            # Drag horizontally across the canvas and trigger Space recenter/pulse.
            cx, cy = width * 0.5, height * 0.55
            page.mouse.move(cx, cy)
            page.mouse.down()
            for step in range(1, 9):
                page.mouse.move(cx + step * 48, cy - 12, steps=2)
                page.wait_for_timeout(35)
            page.mouse.up()
            page.keyboard.press("Space")
            page.wait_for_timeout(150)

            scroll_y = page.evaluate("() => window.scrollY")
            require(scroll_y == 0, f"{label}: Space scrolled page to {scroll_y}px")

        before_lang = metrics["lang"]
        page.click("#lang-toggle")
        after_lang_metrics = page.evaluate(
            """() => ({
                lang: document.documentElement.lang,
                overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
                overflowY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
            })"""
        )
        require(
            after_lang_metrics["lang"] != before_lang,
            f"{label}: language toggle stayed {before_lang}",
        )
        require(
            after_lang_metrics["overflowX"] == 0,
            f"{label}: horizontal overflow after lang switch ({after_lang_metrics['overflowX']}px)",
        )
        require(
            after_lang_metrics["overflowY"] == 0,
            f"{label}: vertical overflow after lang switch ({after_lang_metrics['overflowY']}px)",
        )

        require(not console_errors, f"{label}: console errors: {console_errors}")
        require(not page_errors, f"{label}: page errors: {page_errors}")
        print(f"PASS [{label} {width}x{height}] canvas={metrics['canvasW']}x{metrics['canvasH']}")
    finally:
        context.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Smoke-test built dist/ in headless Chromium.")
    parser.add_argument(
        "--software",
        action="store_true",
        help="Force SwiftShader software WebGL2 instead of hardware GPU.",
    )
    args = parser.parse_args()

    if not (DIST_DIR / "index.html").is_file():
        print("dist/index.html missing — run `bun run build` first.", file=sys.stderr)
        return 1

    server, base_url = start_dist_server(DIST_DIR)
    try:
        cv_bytes = check_cv_endpoint(base_url)
        print(f"PASS [/cv.pdf] 200 OK ({cv_bytes:,} bytes)")

        launch_args = ["--enable-webgl", "--ignore-gpu-blocklist"]
        if args.software:
            launch_args += ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        else:
            launch_args += ["--use-gl=angle"]

        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(headless=True, channel="chrome", args=launch_args)
            except Exception:
                browser = p.chromium.launch(headless=True, args=launch_args)
            try:
                run_viewport_check(browser, base_url, "desktop", 1440, 900, sweep_orbit=True)
                run_viewport_check(browser, base_url, "mobile", 390, 844, sweep_orbit=False)
            finally:
                browser.close()
        return 0
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
