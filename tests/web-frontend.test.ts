import express from "express";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { registerWebFrontend } from "../server/_core/webFrontend";

const servers: Server[] = [];
const directories: string[] = [];

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return address.port;
}

function api(app: express.Express) {
  app.get("/api/health", (_req, res) => res.json({ ok: true }));
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("web frontend", () => {
  it("serves Expo static routes and assets in production without intercepting the API", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "emulator-web-"));
    directories.push(root);
    await mkdir(path.join(root, "oauth"), { recursive: true });
    await mkdir(path.join(root, "_expo", "static"), { recursive: true });
    await Promise.all([
      writeFile(path.join(root, "index.html"), "home"),
      writeFile(path.join(root, "benchmark.html"), "benchmark"),
      writeFile(path.join(root, "oauth", "callback.html"), "callback"),
      writeFile(path.join(root, "+not-found.html"), "not found"),
      writeFile(path.join(root, "_expo", "static", "example.js"), "console.log('asset')"),
    ]);
    const app = express();
    const server = createServer(app);
    api(app);
    registerWebFrontend(app, server, { mode: "production", webRoot: root });
    const base = `http://127.0.0.1:${await listen(server)}`;
    expect(await (await fetch(`${base}/`)).text()).toBe("home");
    expect(await (await fetch(`${base}/benchmark?tab=sample`)).text()).toBe("benchmark");
    expect(await (await fetch(`${base}/oauth/callback/`)).text()).toBe("callback");
    expect(await (await fetch(`${base}/_expo/static/example.js`)).text()).toBe("console.log('asset')");
    expect(await (await fetch(`${base}/api/health`)).json()).toEqual({ ok: true });
    const missing = await fetch(`${base}/missing`);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("not found");
    expect((await fetch(`${base}/api/missing`)).status).toBe(404);
  });

  it("proxies Metro requests and headers in development, leaving API paths to Express", async () => {
    const metro = createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ path: req.url, method: req.method, host: req.headers.host }));
    });
    const metroPort = await listen(metro);
    const app = express();
    const server = createServer(app);
    api(app);
    registerWebFrontend(app, server, { mode: "development", metroPort });
    const port = await listen(server);
    const base = `http://127.0.0.1:${port}`;
    const response = await fetch(`${base}/benchmark?tab=sample`);
    expect(await response.json()).toEqual({ path: "/benchmark?tab=sample", method: "GET", host: `127.0.0.1:${port}` });
    expect(await (await fetch(`${base}/api/health`)).json()).toEqual({ ok: true });
    expect((await fetch(`${base}/api/missing`)).status).toBe(404);
  });
});
