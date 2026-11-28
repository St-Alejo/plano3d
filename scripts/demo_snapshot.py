"""Copia la cuenta demo de una API de Plano 3D en archivos estáticos para la demo sin servidor.

Uso:  python scripts/demo_snapshot.py https://<api>  frontend/public/demo-api

Escribe un espejo de las respuestas GET que la web necesita (proyectos, modelos, imágenes,
renders, revisiones, destacados). La web en modo demo (VITE_DEMO=1) las lee con `src/demo/`.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = sys.argv[1].rstrip("/") + "/api"
OUT = Path(sys.argv[2])


def get(path: str, token: str | None = None, method: str = "GET") -> bytes | None:
    req = urllib.request.Request(API + path, method=method)
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                return res.read()
        except urllib.error.HTTPError as exc:
            print(f"  {exc.code} {path}")
            return None
        except urllib.error.URLError:
            # la app escala a cero: el primer arranque puede rechazar conexiones un rato
            time.sleep(10 * (attempt + 1))
    raise SystemExit(f"sin conexión: {path}")


def save(rel: str, data: bytes | None) -> None:
    if data is None:
        return
    target = OUT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def main() -> None:
    session = json.loads(get("/auth/demo", method="POST") or b"{}")
    token = session["access_token"]
    # la web solo necesita la forma de la sesión: los tokens reales no se publican
    public = {**session, "access_token": "demo-access", "refresh_token": "demo-refresh"}
    save("auth/demo.json", json.dumps(public).encode())
    save("auth/me.json", get("/auth/me", token))
    save("auth/config.json", get("/auth/config"))
    save("photos/status.json", get("/photos/status", token))

    featured = json.loads(get("/featured") or b"[]")
    save("featured.json", json.dumps(featured).encode())
    for f in featured:
        save(f"featured/{f['id']}.json", get(f"/featured/{f['id']}"))

    projects = json.loads(get("/projects", token) or b"[]")
    save("projects.json", json.dumps(projects).encode())
    for p in projects:
        pid = p["id"]
        print(pid)
        save(f"projects/{pid}.json", get(f"/projects/{pid}", token))
        save(f"projects/{pid}/revisions.json", get(f"/projects/{pid}/revisions", token))
        save(f"projects/{pid}/progress.json", get(f"/projects/{pid}/progress", token))
        if p.get("has_source"):
            for kind in ("rectified", "original"):
                save(f"projects/{pid}/image-{kind}", get(f"/projects/{pid}/image?kind={kind}", token))
        renders = json.loads(get(f"/projects/{pid}/renders", token) or b"[]")
        save(f"projects/{pid}/renders.json", json.dumps(renders).encode())
        for r in renders:
            save(f"projects/{pid}/renders/{r['id']}", get(f"/projects/{pid}/renders/{r['id']}", token))


if __name__ == "__main__":
    main()
