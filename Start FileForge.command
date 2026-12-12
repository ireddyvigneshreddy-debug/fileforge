#!/bin/bash
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$DIR"

echo "⚡ Starting FileForge Pro Offline..."

# Ensure static export exists (next.config.ts uses output: 'export')
if [ ! -d "out" ]; then
  echo "Building static FileForge bundle..."
  npm run build
fi

# Check if server is already running on port 3000
if lsof -Pi :3000 -sTCP:LISTEN -t >/dev/null ; then
  echo "FileForge is already running on http://localhost:3000"
else
  # Serve static export cleanly with full MIME support (.mjs, .wasm, .bcmap, .gz) and clean URLs
  node -e '
    const http = require("http");
    const fs = require("fs");
    const path = require("path");
    const root = path.resolve(process.argv[1]);
    const mime = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".mjs": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".webmanifest": "application/manifest+json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
      ".wasm": "application/wasm",
      ".bcmap": "application/octet-stream",
      ".gz": "application/gzip",
      ".txt": "text/plain; charset=utf-8",
      ".ttf": "font/ttf",
      ".woff2": "font/woff2"
    };
    http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]).replace(/\/+$/, "") || "/";
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const candidates = [
        path.join(root, rel),
        path.join(root, rel + ".html"),
        path.join(root, rel, "index.html")
      ];
      for (const file of candidates) {
        if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) {
          const ext = path.extname(file).toLowerCase();
          res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream" });
          fs.createReadStream(file).pipe(res);
          return;
        }
      }
      const notFound = path.join(root, "404.html");
      if (fs.existsSync(notFound)) {
        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        fs.createReadStream(notFound).pipe(res);
      } else {
        res.writeHead(404);
        res.end("Not Found");
      }
    }).listen(3000, "127.0.0.1");
  ' "$DIR/out" >/dev/null 2>&1 &
  sleep 1
fi

open "http://localhost:3000"

echo "✅ FileForge is active at http://localhost:3000"
echo "You can close this terminal window whenever you're done."
