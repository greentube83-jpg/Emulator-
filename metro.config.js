const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const { createDevApiProxy } = require("./scripts/dev-api-proxy.cjs");

const config = getDefaultConfig(__dirname);
// Exported bundles must not trigger Metro reloads or pollute dependency lookup.
const projectRoot = __dirname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
config.resolver.blockList = [
  ...config.resolver.blockList,
  new RegExp(`^(?:${projectRoot}[/\\\\])?dist[/\\\\]`),
];
const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) =>
  createDevApiProxy(enhanceMiddleware(middleware, server));

module.exports = withNativeWind(config, {
  input: "./global.css",
});
