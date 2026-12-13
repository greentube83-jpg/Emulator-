import "dotenv/config";
import express from "express";
import { createServer } from "http";
import * as tls from "node:tls";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { createCorsMiddleware } from "./cors";
import { clearLegacySessionCookie } from "./cookies";
import { registerPlatformApi } from "./platformApi";
import { registerPlatformMcp } from "./platformMcp";
import { registerWebFrontend } from "./webFrontend";

// Node 22.19+ can combine its bundled roots with system trust (e.g. a managed
// development proxy). Older Node versions keep their normal bundled defaults.
if (typeof tls.getCACertificates === "function" && typeof tls.setDefaultCACertificates === "function") {
  const system = tls.getCACertificates("system");
  if (system.length) tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...system]);
}

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.use(createCorsMiddleware());
  app.use(clearLegacySessionCookie());

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  registerStorageProxy(app);
  registerOAuthRoutes(app);
  registerPlatformApi(app);
  registerPlatformMcp(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  registerWebFrontend(app, server);

  const port = parseInt(process.env.PORT || "3000");
  server.listen(port, "0.0.0.0", () => {
    console.log(`[api] server listening on port ${port}`);
  });
}

startServer().catch(() => {
  console.error("[api] server failed to start");
});
