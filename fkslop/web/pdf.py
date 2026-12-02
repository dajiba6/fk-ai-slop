"""Print an item's /p/<id>/print page to PDF with headless Chromium, cached until the item or the frontend changes."""
import hashlib
import threading
import urllib.parse

from fkslop import config, store

CACHE_DIR = config.DATA_DIR / "cache" / "pdf"
_lock = threading.Lock()


def render(iid, frontend_index, base):
    """`base` is the public origin printed in the document; Chromium itself loads the page over loopback."""
    target = CACHE_DIR / f"{iid}-{hashlib.sha1(base.encode()).hexdigest()[:8]}.pdf"
    inputs = [p for p in store.item_dir(iid).iterdir() if p.is_file()] + [frontend_index]
    newest = max(p.stat().st_mtime for p in inputs)
    with _lock:
        if target.is_file() and target.stat().st_mtime >= newest:
            return target
        from playwright.sync_api import sync_playwright

        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        partial = target.with_suffix(".part")
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--no-proxy-server"])
            try:
                page = browser.new_page()
                page.goto(f"http://127.0.0.1:{config.PORT}/p/{iid}/print?base={urllib.parse.quote(base, safe='')}",
                          wait_until="networkidle", timeout=60000)
                page.wait_for_selector("[data-print-ready]", timeout=60000)
                page.evaluate("document.fonts.ready")
                page.pdf(path=str(partial), format="A4", print_background=True,
                         margin={"top": "16mm", "bottom": "16mm", "left": "14mm", "right": "14mm"})
            finally:
                browser.close()
        partial.replace(target)
    return target
