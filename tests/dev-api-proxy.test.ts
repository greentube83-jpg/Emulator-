import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { createDevApiProxy, isApiPath } from "../scripts/dev-api-proxy.cjs";

const servers: Server[] = [];

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return address.port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
});

describe("Expo development API proxy", () => {
  it("only proxies API and storage paths", () => {
    expect(isApiPath("/api")).toBe(true);
    expect(isApiPath("/api/health?x=1")).toBe(true);
    expect(isApiPath("/manus-storage/public/example")).toBe(true);
    expect(isApiPath("/apiary")).toBe(false);
    expect(isApiPath("/benchmark")).toBe(false);
  });

  it("forwards method, body, query and browser-facing headers, and leaves Metro paths alone", async () => {
    const upstream = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        res.statusCode = 201;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ method: req.method, path: req.url, host: req.headers.host, proto: req.headers["x-forwarded-proto"], body }));
      });
    });
    const port = await listen(upstream);
    const proxy = createDevApiProxy((_req: unknown, res: { end: (text: string) => void }) => res.end("metro"), port);
    const frontendPort = await listen(createServer(proxy));
    const base = `http://127.0.0.1:${frontendPort}`;
    const response = await fetch(`${base}/api/echo?test=1`, {
      method: "POST",
      headers: { "X-Forwarded-Proto": "https", "Content-Type": "text/plain" },
      body: "hello",
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ method: "POST", path: "/api/echo?test=1", host: `127.0.0.1:${frontendPort}`, proto: "https", body: "hello" });
    expect(await (await fetch(`${base}/benchmark`)).text()).toBe("metro");
  });
});
