# Meridian coding rules

Apply these five rules to changes in this repository. Use the [code map](docs/code-map.md) to find the affected workflow and [package.json](package.json) for current commands.

## 1. Start with one user outcome

Identify who is using Meridian, what they need to do and what must stay unchanged. Read the affected code and tests, check the existing diff and preserve unrelated work. Start with the smallest useful change, verify it, then finish the requested scope. State reasonable assumptions. Ask only when a missing decision changes the outcome.

## 2. Verify the result the user relies on

Exercise the affected workflow with disposable data. Pick the checks that fit the change.

- **Pricing** — Trace SKU, region, currency, billing unit, quantity, hours, term and discount through to the displayed amount. Check the arithmetic independently. Distinguish a missing rate from an explicit free allowance. Never present a previous region’s price as the new one.
- **Save and export** — Reopen the saved record and compare its values. Inspect the downloaded file, including currency, monthly and upfront totals. Preserve original Calculator exports, agreement prices and version history. Follow the [refresh rules](docs/cost-modeling.md#refresh-azure-pricing).
- **UI and diagrams** — Try the changed flow at desktop and phone widths. Check keyboard access, labels and overflow. Reconcile the diagram’s charges with the selected estimate and check that optional services are only charged once.
- **Access** — For tenant or permission changes, check both an allowed user and a denied user. Keep customer data, credentials, cookies and raw network payloads out of review evidence.

## 3. Define a pass before coding

Derive expected results from the user’s requirements. Include a normal case, an edge case and a failure case where applicable. Keep those expectations fixed while debugging. Never skip a failing check or weaken an assertion to pass CI. For consequential changes, give an independent reviewer the requirements and diff. Reproduce reported issues before changing the code.

For example, the retail calculator tests use **fictional USD rates** for two VMs running 100 hours each. Edit the line’s region, keeping SKU, quantity and hours fixed.

| Case | Expected result |
| --- | --- |
| Canada Central at $0.25 per VM-hour | The monthly charge is $50.00. |
| Canada East has no matching rate in the fixture | Clear the previous amount while loading. Show the line as unpriced, withhold the total and block a customer quote. |
| East US at $0.30 per VM-hour | Show $60.00 and clear the warning. |
| A Canada Central response arrives after East US | Keep East US selected and $60.00 visible. |

These checks cover new retail lookups. An unmatched saved Calculator line retains its original amount and unverified status during refresh.

## 4. Turn recurring mistakes into regression tests

Reproduce a defect before fixing it when possible. Add a focused check beside the affected code. Show it failing on the original behaviour and passing after the fix. If a requirement needs human judgment, record a specific review question.

- Match CI with Node 22 and `npm ci`. Start with the relevant suite, for example `npm test -- src/lib/calculator/quote.test.ts`. Then run `npm run typecheck` and `npm test` for code changes.
- For UI changes, install Chromium with `npx playwright install --with-deps chromium` and run `npm run test:browser`. It uses an isolated build and disposable data. The [regional browser check](scripts/browser/regional-quote.mjs) uses fixed responses.
- Use `npm run test:live` when live retail verification is needed. Distinguish fixtures from live Azure results. Use an isolated database for `npm run build`, which also runs migrations.

## 5. Leave consequential decisions with the owner

When alternatives affect customers, compare them on the same task and data. Explain the trade-off and recommend one. Respect decisions and authorization already given. Confirm authorization for the target before publishing, sending, spending money, deleting data or deploying. A merge to `main` triggers the [Azure deployment workflow](.github/workflows/azure-deploy.yml).

Report what changed, expected and observed results, commands and checks still unverified. State whether the work is on a branch, merged or verified in an environment. Include recovery steps for consequential changes. Use the [pull request template](.github/pull_request_template.md) to keep this evidence with the diff.
