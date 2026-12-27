import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

export async function ready(url, revision, request = fetch) {
  if (!/^https:\/\/[a-z0-9-]+\.azurewebsites\.net$/.test(url) || !/^[a-f0-9]{40}$/.test(revision)) return false;
  try {
    const res = await request(url + "/api/health", { redirect:"error", cache:"no-store", signal:AbortSignal.timeout(12000) });
    if (res.status !== 200) return false;
    const data = await res.json();
    return data.ready === true && data.revision === revision;
  } catch { return false; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (let attempt = 1; attempt <= 30; attempt++) {
    if (await ready(process.argv[2], process.argv[3])) {
      console.log("PASS restricted database and deployed revision");
      process.exit(0);
    }
    if (attempt < 30) await sleep(10000);
  }
  console.error("The requested revision did not report ready. Review the restricted login and startup checks.");
  process.exitCode = 1;
}
