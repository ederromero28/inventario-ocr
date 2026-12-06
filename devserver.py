import json
import subprocess
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


class BranchHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path == "/__branch":
            try:
                result = subprocess.run(
                    ["git", "branch", "--show-current"],
                    cwd=ROOT,
                    check=True,
                    capture_output=True,
                    text=True,
                )
                branch = result.stdout.strip()
                if not branch:
                    raise RuntimeError("Git devolvió un nombre de rama vacío.")
            except (OSError, subprocess.SubprocessError, RuntimeError) as err:
                self.send_error(500, "No se pudo detectar la rama Git: " + str(err))
                return

            body = json.dumps({"branch": branch}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        super().do_GET()


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", PORT), BranchHandler) as server:
        print("Inventario OCR: http://127.0.0.1:{}/ (rama Git detectada automáticamente)".format(PORT))
        server.serve_forever()
