# Browser regression checks

From the repository root, use Node 22 or newer and run the following commands.

```sh
npm ci
npx playwright install --with-deps chromium
npm run test:browser
```

If Chromium is already installed, you can skip the second command and set `CHROMIUM_PATH` to its executable for the test run.

The runner copies build inputs to a temporary directory and builds Meridian with local responses for optional fonts. It binds Next to a free port on `127.0.0.1` and uses an in-memory PGlite database. The AVD scenario runs as a guest. Each signed-in scenario creates a synthetic user, organization and what-if sheet. The server receives a fresh environment without database or mail credentials. Browser requests stay on the local origin, and the test server blocks outbound TCP. There is no need for Azure credentials, a live price feed, or a running development server.

Chromium runs at 1360 × 900 and 390 × 844. The mobile run includes touch input and a mobile viewport. Checks cover the following workflows.

- Create a CAD sheet through the API and add a Canada Central VM in the editor. Hold the price response until a new title is saved, then check the title and row count after reload.
- Edit counts, reject invalid entries, handle an unsuccessful save, retry, and print immediately after editing during an earlier write. Compare the reopened document with the quote and a server-generated CSV. The fixture charges CAD 3,600 over 36 months for one VM, or CAD 100 per month.
- Verify dialog keyboard focus, role and grouping labels, axe label checks and page width.
- Verify AI regional pricing, currency overrides, negotiated savings and the quote preview. Check all AI presets and missing embedding rates.
- Verify theme contrast, email preview and link revocation, platform permissions, hourly usage gaps and workbook mapping.
- Open Azure Local with all regions selected, find a region by code, switch to Global, select a product beyond the first 24 and change currency. Check that search, clear and Back preserve the intended service.
- Follow the architecture link as the selected design changes. Check numbered hops, the return to Functions, network boundary validation, security, logging and monitoring.
- Explore the five hybrid identity and access stages. Simulate a live AVD price outage, open all 20 components with the keyboard, switch all six paths, check staff identity sync and access boundaries, apply spare hosts, reconcile shared audit costs and check the three KQL examples.

The runner coordinates delays with intercepted requests and explicit responses. It removes the temporary app after the run. The pull-request workflow is separate from release checks. Its only failure artifact is `coverage/browser/summary.json`, containing test names, viewport dimensions and pass status. Reproduce a failure locally using the same command. No traces, screenshots, cookies, workbooks or request bodies are uploaded.
