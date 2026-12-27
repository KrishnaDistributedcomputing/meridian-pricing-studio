import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { constants, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { chromium, expect } from "@playwright/test";
import { checkCanvas } from "./canvas.mjs";
import { checkEditor } from "./editor.mjs";
import { checkContrast } from "./contrast.mjs";
import { checkArchitecture } from "./architectures.mjs";
import { checkReview } from "./review.mjs";
import { checkPublicMcp } from "./public-mcp.mjs";
import { checkPlanning } from "./planning.mjs";
import { checkImports } from "./imports.mjs";
import { checkProductDemo, checkCostingDemo } from "./product-demo.mjs";
import { checkEstimateWorkflow } from "./estimate-workflow.mjs";
import { checkGuide } from "./guide.mjs";
import { checkFabric } from "./fabric.mjs";
import { checkAvd } from "./avd.mjs";
import { checkCatalog } from "./catalog.mjs";

const cwd = mkdtempSync(join(tmpdir(), "meridian-browser-"));
const env = {
  PATH: process.env.PATH, HOME: cwd, NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1", NODE_OPTIONS: "--require=./offline.cjs",
  APP_ORIGIN: "https://example.invalid",
  MERIDIAN_ACCESS_SECRET: randomBytes(32).toString("hex"),
  NEXT_FONT_GOOGLE_MOCKED_RESPONSES: join(cwd, "fonts.cjs"),
};
const next = "node_modules/next/dist/bin/next";
let browser, server;
let stage = "isolated production build", viewport;
const results = [];

const sample=process.argv.includes("--warm-demo");
const warm=process.argv.includes("--regional-warm");
const regional = warm || process.argv.includes("--regional-live");
async function start() {
  // Copy only build inputs. Leave local .env files, caches and databases behind.
  for (const file of ["node_modules", "package.json", "package-lock.json", "next.config.ts", "tsconfig.json",
    "src", "docs", "scripts/hub-demo", "scripts/prepare-retail.mjs", "migrations", "db/migrations", "db/canvas-migrations", "db/planning-migrations", "db/pricing-migrations"]) {
    cpSync(file, join(cwd, file), {recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE});
  }
  cpSync("scripts/browser/offline.cjs", join(cwd, "offline.cjs"));
  cpSync("scripts/browser/fonts.cjs", join(cwd, "fonts.cjs"));

  const runtime={...env};
  // Only an explicitly requested regional run uses the live public Azure price service.
  // The build and the ordinary browser suite remain offline with disposable data.
  if(warm || sample){
    const online={PATH:env.PATH,HOME:env.HOME,NODE_ENV:"production"};
    execFileSync(process.execPath,["scripts/prepare-retail.mjs","--verify",...(sample?["--sample"]:[])],{cwd,env:online,stdio:"inherit",timeout:sample ? 495000 : 1650000});
  } else if(regional) delete runtime.NODE_OPTIONS;
  execFileSync(process.execPath, [next, "build"], {cwd, env, stdio: "inherit"});
  server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", "0"],
    {cwd, env:runtime, stdio: ["ignore", "pipe", "inherit"]});
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Next did not start")), 30000);
    server.once("exit", () => { clearTimeout(timer); reject(new Error("Next stopped")); });
    server.once("error", reject);
    let output = "";
    server.stdout.on("data", chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) {
        clearTimeout(timer);
        server.stdout.removeAllListeners("data");
        server.stdout.resume();
        resolve(match[0]);
      }
    });
  });
}

async function exercise(origin, check, name, {guest = false} = {}) {
  stage = name;
  const context = await browser.newContext({
    baseURL: origin, viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600,
    serviceWorkers: "block", reducedMotion: "reduce",
  });
  try {
    await context.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    page.setDefaultTimeout(12000);

    const register = async (path, data) => {
      const response = await page.request.post(path, {data, headers: {Origin: origin}, maxRedirects: 0});
      expect(response.ok(), path + " HTTP " + response.status()).toBeTruthy();
      return response.json();
    };
    let id;
    if (!guest) {
      const password = randomBytes(18).toString("hex") + "9!aB";
      await register("/api/auth/register", {
        username: "tester" + randomBytes(8).toString("hex"), password, confirm: password, organization: "Browser fixtures",
      });
      const {sheet} = await register("/api/sheets", {
        document: {name: "VM draft", defaultRegion: "canadacentral", currency: "CAD", items: []},
      });
      id = sheet.id;
    }
    await check({page, origin, id, adminPassword: env.MERIDIAN_ACCESS_SECRET, step: label => { stage = label; }});
    expect(errors, "Unhandled browser errors").toEqual([]);
    results.push({name, viewport, passed: true});
    console.log("Passed", name, viewport.width);
  } finally {
    await context.close();
  }
}

try {
  const origin = await start();
  if(regional) {
    stage="staged architecture pricing";
    const audit=spawn("npm",["run","test:live:architectures"],{
      env:{...process.env,MERIDIAN_STAGED_ORIGIN:origin},stdio:"inherit",
    });
    const [code]=await once(audit,"exit");
    if(code!==0) throw Error("Staged architecture check failed");
  }
  stage = "launch Chromium";
  browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  const screens = {desktop:{width:1360,height:900},mobile:{width:390,height:844}};
  const selection = process.env.MERIDIAN_BROWSER_VIEWPORT;
  if (selection && !Object.hasOwn(screens,selection)) throw Error("Unknown browser viewport");
  for (viewport of selection ? [screens[selection]] : Object.values(screens)) {
    // CI runs the complete offline UI suite in its own job. Here, exercise
    // the real release rates and the interactive quote on both viewports.
    if(warm && process.argv.includes("--pricing-only")) {
      await exercise(origin, opts=>checkCostingDemo({...opts,live:true}), "real release prices for costing demo", {guest:true});
      continue;
    }
    await exercise(origin, async options => {
      await checkCanvas(options);
      await checkEditor(options);
    }, "design canvas and sheet workflow");
    await exercise(origin, async options => {
      await checkContrast(options);
      await checkEstimateWorkflow(options);
    }, "contrast, AI presets and Studio costing workflow");
    await exercise(origin, checkReview, "email and platform usage");
    // Reuse the signed-in fixture. Two viewports already exercise all eight
    // registrations allowed in the test server's registration window.
    await exercise(origin, async options => {
      await checkPlanning(options);
      await checkImports(options);
      await checkCatalog(options);
    }, "version mapping and service pricing");
    if(sample || warm) await exercise(origin, opts=>checkCostingDemo({...opts,live:true}), "real release prices for costing demo", {guest:true});
    await exercise(origin, checkPublicMcp, "public MCP and setup", {guest:true});
    await exercise(origin, checkProductDemo, "public interactive product tour", {guest:true});
    await exercise(origin, checkGuide, "Pricing guide and workspace navigation", {guest:true});
    await exercise(origin, checkFabric, "Fabric guided costing", {guest:true});
    await exercise(origin, checkAvd, "AVD architecture and budget", {guest:true});
    await exercise(origin, checkArchitecture, "architecture data and security flows", {guest:true});
  }
} catch (error) {
  // A fixed test stage and viewport are sufficient to reproduce a failure.
  // Never write traces, headers, network payloads, cookies or screenshots.
  const source = error?.stack?.match(/scripts\/browser\/[a-z-]+\.mjs:\d+/)?.[0];
  console.error("Failed", stage, viewport, source || "browser setup");
  results.push({name: stage, viewport, passed: false});
  process.exitCode = 1;
} finally {
  mkdirSync("coverage/browser", {recursive: true});
  writeFileSync("coverage/browser/summary.json", JSON.stringify(results, null, 2));
  await browser?.close();
  if (server?.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  rmSync(cwd, {recursive: true, force: true});
}
