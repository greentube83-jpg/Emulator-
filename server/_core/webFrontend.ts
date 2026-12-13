import express, { type Express } from "express";
import { existsSync } from "node:fs";
import { request, type Server } from "node:http";
import path from "node:path";

function isBackendPath(url: string) {
  const pathname = url.split("?", 1)[0];
  return pathname === "/api" || pathname.startsWith("/api/") || pathname === "/manus-storage" || pathname.startsWith("/manus-storage/");
}

function staticFrontend(app: Express, webRoot: string) {
  const root = path.resolve(webRoot);
  if (!existsSync(path.join(root, "index.html"))) return;
  app.use(express.static(root, { index: false }));
  app.get("*", (req, res, next) => {
    if (isBackendPath(req.path)) return next();
    const pathname = req.path.replace(/\/+$/, "") || "/";
    const relative = pathname === "/" ? "index.html" : `${pathname.slice(1)}.html`;
    const candidates = pathname === "/" ? [relative] : [relative, `${pathname.slice(1)}/index.html`];
    for (const candidate of candidates) {
      const target = path.resolve(root, candidate);
      if (target.startsWith(`${root}${path.sep}`) && existsSync(target)) return res.sendFile(target);
    }
    if (path.extname(pathname)) return next();
    const notFound = path.join(root, "+not-found.html");
    if (existsSync(notFound)) return res.status(404).sendFile(notFound);
    return res.sendFile(path.join(root, "index.html"));
  });
}

function developmentFrontend(app: Express, server: Server, port: number) {
  app.use((req, res, next) => {
    if (isBackendPath(req.path)) return next();
    const upstream = request({ hostname: "127.0.0.1", port, path: req.originalUrl, method: req.method, headers: req.headers }, (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    });
    upstream.on("error", () => {
      if (res.headersSent) return res.destroy();
      res.status(502).type("text/plain").send("The Expo web server is unavailable. Start it with pnpm dev:metro.");
    });
    req.pipe(upstream);
  });

  server.on("upgrade", (req, socket, head) => {
    if (isBackendPath(req.url || "")) return;
    const upstream = request({ hostname: "127.0.0.1", port, path: req.url, method: req.method, headers: req.headers });
    upstream.on("upgrade", (response, remote, remoteHead) => {
      socket.write(`HTTP/${response.httpVersion} ${response.statusCode} ${response.statusMessage}\r\n`);
      for (let index = 0; index < response.rawHeaders.length; index += 2) {
        socket.write(`${response.rawHeaders[index]}: ${response.rawHeaders[index + 1]}\r\n`);
      }
      socket.write("\r\n");
      if (remoteHead.length) socket.write(remoteHead);
      if (head.length) remote.write(head);
      remote.pipe(socket);
      socket.pipe(remote);
      remote.on("error", () => socket.destroy());
      socket.on("error", () => remote.destroy());
    });
    upstream.on("error", () => socket.destroy());
    upstream.end();
  });
}

export function registerWebFrontend(app: Express, server: Server, options: { mode?: string; webRoot?: string; metroPort?: number } = {}) {
  const mode = options.mode ?? process.env.NODE_ENV;
  if (mode === "production") staticFrontend(app, options.webRoot ?? path.resolve(process.cwd(), "dist/web"));
  else if (mode === "development") developmentFrontend(app, server, options.metroPort ?? Number(process.env.EXPO_PORT || 8081));
}
