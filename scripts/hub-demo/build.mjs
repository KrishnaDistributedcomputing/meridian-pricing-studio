import { build } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
const project = resolve(here, "../..");
const output = resolve(process.argv[2] || "Meridian-Hub-and-Spoke-3D.html");
const result = await build({
  root: project,
  configFile: false,
  envDir: false,
  publicDir: false,
  resolve: { alias: { "@": resolve(project, "src") } },
  oxc: { jsx: { runtime: "automatic" } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    target: "es2020", cssCodeSplit: false, write: false, sourcemap: false,
    lib: { entry: resolve(here, "main.tsx"), name: "MeridianHub", fileName: "meridian", formats: ["iife"] },
  },
});
const files = (Array.isArray(result) ? result : [result]).flatMap(bundle => bundle.output);
const styles = files.find(file => file.type === "asset" && file.fileName.endsWith(".css"));
const code = files.find(file => file.type === "chunk");
if (!code || !styles || files.length !== 2) throw Error("Expected one script and one stylesheet.");
const css = String(styles.source);
if (/@import|url\s*\(\s*['"]?(?!data:)[a-z0-9.]/i.test(css)) throw Error("External media reference");
const script = code.code.replace(/<\/script/gi, "<\\/script");
const license = readFileSync(resolve(project, "node_modules/react/LICENSE"), "utf8");
const html = `<!doctype html>
<!-- React, React DOM and Scheduler
${license} -->
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Architecture costs · Microsoft WAF and CAF · Meridian</title><style>${css}</style></head>
<body><div id="app"></div><noscript>This interactive architecture needs JavaScript. Open this file in a web browser with JavaScript enabled.</noscript><script>${script}</script></body></html>`;

writeFileSync(output,html);
console.log(output, Buffer.byteLength(html),"bytes");
