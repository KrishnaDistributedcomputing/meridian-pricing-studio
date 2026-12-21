// Preloaded only in the disposable Next server and build processes.
// Reject non-loopback TCP connections before DNS, including fetch and SMTP.
const { Socket } = require("node:net");
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (typeof host === "string" && !["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("External network is disabled in browser tests");
  }
  return connect.apply(this, args);
};
