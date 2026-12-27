// Preloaded only in the disposable Next server and build processes.
// Reject non-loopback TCP connections before DNS, including fetch and SMTP.
const { Socket } = require("node:net");
// In this suite a cache miss cannot reach Azure. Reject it before Undici
// creates a socket. A TCP failure becomes a retryable TypeError and can
// exhaust the planner's deadline while it checks many meters in sequence.
// Warm runs still read the real cached rates. Live runs omit this preload.
const originalFetch = globalThis.fetch;
globalThis.fetch = async function offlineFetch(resource, init) {
  const url = resource instanceof Request ? resource.url : String(resource);
  if (URL.canParse(url) && new URL(url).origin === "https://prices.azure.com") {
    throw new Error("Azure retail requests are disabled in offline browser tests");
  }
  return originalFetch.call(this, resource, init);
};
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (typeof host === "string" && !["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("External network is disabled in browser tests");
  }
  return connect.apply(this, args);
};
