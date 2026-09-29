"""Regenerates content/manifest.json, the list of .md files the site loads.

    python build.py          regenerate the manifest (do this before deploying)
    python build.py serve    serve the site at http://localhost:8080, regenerating
                             the manifest on every page load
"""
import json
import socket
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONTENT = ROOT / "content"
MANIFEST = CONTENT / "manifest.json"
KINDS = ("nodes", "exercises")


def build():
    manifest = {}
    for kind in KINDS:
        # Files starting with "_" (like _template.md) are skipped.
        files = sorted(p for p in (CONTENT / kind).rglob("*.md") if not p.name.startswith("_"))
        seen = {}
        for p in files:
            if p.stem in seen:
                print(f"warning: two {kind} files share the id '{p.stem}': {seen[p.stem]} and {p}")
            seen[p.stem] = p
        manifest[kind] = [p.relative_to(ROOT).as_posix() for p in files]

    data = (json.dumps(manifest, indent=2) + "\n").encode()
    if not MANIFEST.exists() or MANIFEST.read_bytes() != data:
        MANIFEST.write_bytes(data)
    return manifest


class DevHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".md": "text/markdown; charset=utf-8",
    }

    def do_GET(self):
        if self.path.split("?")[0] == "/content/manifest.json":
            build()
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # edits to .md files show up on reload
        super().end_headers()


if __name__ == "__main__":
    m = build()
    print(f"manifest: {len(m['nodes'])} nodes, {len(m['exercises'])} exercises")
    if sys.argv[1:2] == ["serve"]:
        port = int(sys.argv[2]) if len(sys.argv) > 2 else 8080
        print(f"serving on http://localhost:{port}")
        handler = partial(DevHandler, directory=str(ROOT))
        # Listen on IPv6 loopback too: browsers try ::1 for "localhost" first, and on
        # Windows each failed attempt costs ~300 ms per request.
        try:
            v6 = type("V6Server", (ThreadingHTTPServer,), {"address_family": socket.AF_INET6})
            threading.Thread(target=v6(("::1", port), handler).serve_forever, daemon=True).start()
        except OSError:
            pass
        ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
