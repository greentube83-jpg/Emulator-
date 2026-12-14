const http = require("node:http");

function isApiPath(url = "") {
  const pathname = url.split("?", 1)[0];
  return ["/api", "/manus-storage"].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function createDevApiProxy(middleware, port = Number(process.env.API_PORT || 3000)) {
  return (req, res, next) => {
    if (!isApiPath(req.url)) return middleware(req, res, next);

    const headers = { ...req.headers };
    if (req.headers.host) headers["x-forwarded-host"] = req.headers.host;
    if (!headers["x-forwarded-proto"]) headers["x-forwarded-proto"] = req.socket.encrypted ? "https" : "http";
    // Metro and Express are on the same machine; retain the original Host so
    // same-origin and cookie handling still see the browser-facing origin.
    const upstream = http.request({ hostname: "127.0.0.1", port, path: req.url, method: req.method, headers }, (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    });
    upstream.on("error", () => {
      if (res.headersSent) return res.destroy();
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "api_unavailable" }));
    });
    req.pipe(upstream);
  };
}

module.exports = { createDevApiProxy, isApiPath };
