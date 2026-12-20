# Offline hub and spoke preview

After installing the lockfile dependencies with `npm ci`, run this from the project root.

```sh
node scripts/hub-demo/build.mjs
```

The script writes `Meridian-Hub-and-Spoke-3D.html` in the current directory. Pass an optional output path as the first argument. This build uses the Vite installation included with Vitest and bundles the shared diagram, walkthrough and outcomes components. It does not run the Next.js build, migrations or deployment. Keep the generated HTML outside version control.

Open the file in a current browser with JavaScript enabled. The content security policy blocks external resources and network requests. Workbook import requires browser support for `DecompressionStream("deflate-raw")`. Each workbook stays in memory until it is replaced or the tab is reloaded or closed.

## Import scope

- Choose one Microsoft Azure Pricing Calculator PAYG estimate in a macro-free, unencrypted `.xlsx` file. Confirm that the export is PAYG. A workbook may omit plan metadata.
- The reader uses saved cell values only. It never evaluates formulas. Save updated formula results before opening a workbook.
- Use one supported currency. An ambiguous dollar sign requires confirmation. Selecting a currency labels the source amounts without an FX conversion.
- The reader rejects explicit commitment terms, upfront charges and mismatched monthly totals. Each line already includes its full monthly amount. Quantity stays out of cost arithmetic.
- Reading limits are 15 MiB per file, 2,000 archive entries, 16 MiB per expanded entry and 48 MiB expanded in total. Worksheets are limited to 5,000 populated rows and 40 columns each.
- The standalone preview supports mapping, exploration and practice decisions. Signed-in Meridian Pricing Studio handles real change requests, shared storage, discounts and multiyear comparisons.

## Smoke check

1. Open the HTML offline. Select **Guided demo**, follow the routes, link the two practice charges to the firewall, and verify a CAD 1,230 subtotal. Finish the decision step.
2. Load a CAD PAYG workbook with two lines for 400 and 60 and a total of 460. Check that the app asks for confirmation before replacing the sample.
3. Select the application VM, link both lines, then unlink the 60 charge. The mapped subtotal should move from 460 to 400. **Model business outcomes** should still show the full 460.
4. Open a workbook with a conflicting total. Verify that it is rejected and the previous model remains active.
5. Reload. Check that only the fictional CAD sample is visible and no file is retained.
