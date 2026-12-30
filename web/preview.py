"""Serve the static build on an available loopback port with npm run preview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Preview(SimpleHTTPRequestHandler):
    # Some systems don't register JavaScript modules in their MIME database.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript"}


if __name__ == "__main__":
    dist = Path(__file__).resolve().parent / "dist"
    if not (dist / "app" / "index.html").is_file():
        raise SystemExit("Missing web build. Run npm run preview from the repository root.")

    handler = partial(Preview, directory=str(dist))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        origin = f"http://127.0.0.1:{server.server_port}"
        print(f"Workspace   {origin}/app/")
        print(f"Gallery     {origin}/components/")
        print(f"Home        {origin}/")
        print("Choose the examples/seed folder to try an edit. Download before closing the tab.")
        print("Press Ctrl-C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
