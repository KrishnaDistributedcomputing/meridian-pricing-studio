import { ServerResponse } from "node:http";

const setHeader = ServerResponse.prototype.setHeader;
const appendHeader = ServerResponse.prototype.appendHeader;

function includesAccept(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .split(",")
    .some((part) => part.trim() === "accept");
}

ServerResponse.prototype.setHeader = function (name, value) {
  if (String(name).toLowerCase() === "vary" && !includesAccept(Array.isArray(value) ? value.join(", ") : value)) {
    value = `Accept, ${Array.isArray(value) ? value.join(", ") : value}`;
  }
  return setHeader.call(this, name, value);
};

ServerResponse.prototype.appendHeader = function (name, value) {
  if (String(name).toLowerCase() === "vary" && !includesAccept(this.getHeader("vary"))) {
    setHeader.call(this, "Vary", "Accept");
  }
  return appendHeader.call(this, name, value);
};
