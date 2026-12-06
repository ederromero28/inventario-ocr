import json
import re
import subprocess
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SITE_FILES = (
    "index.html",
    "parser.js",
    "manifest.webmanifest",
    "sw.js",
    "icon-192.png",
    "icon-512.png",
)


def main() -> None:
    result = subprocess.run(
        ["git", "-C", str(ROOT), "branch", "--show-current"],
        check=True,
        capture_output=True,
        text=True,
    )
    branch = result.stdout.strip()
    if not branch:
        raise RuntimeError("No se pudo determinar la rama Git actual.")

    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", branch).strip("-._")
    if not slug:
        raise RuntimeError("El nombre de la rama no se puede usar para nombrar el ZIP.")

    missing = [name for name in SITE_FILES if not (ROOT / name).is_file()]
    if missing:
        raise FileNotFoundError("Faltan archivos del sitio: " + ", ".join(missing))

    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    archive_path = dist / f"inventario-ocr-{slug}.zip"
    sw_source = (ROOT / "sw.js").read_text(encoding="utf-8")
    cache_name = f"inventario-ocr-{slug}"
    sw_content, replacements = re.subn(
        r"(?m)^const CACHE = 'inventario-ocr-[^']+';$",
        f"const CACHE = '{cache_name}';",
        sw_source,
        count=1,
    )
    if replacements != 1:
        raise RuntimeError("No se encontró la versión de caché esperada en sw.js.")

    version = json.dumps({"branch": branch}, ensure_ascii=False, indent=2) + "\n"
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in SITE_FILES:
            content = sw_content.encode("utf-8") if name == "sw.js" else (ROOT / name).read_bytes()
            archive.writestr(name, content)
        archive.writestr("version.json", version.encode("utf-8"))

    print(f"ZIP creado para la rama {branch}: {archive_path}")


if __name__ == "__main__":
    main()
