import { catalog, designFor } from "@/lib/architecture/catalog";
import { currentRole, legacyServerlessRoles } from "@/lib/architecture/roles";
import { budgetAmount, type Budget, type Tags } from "@/lib/architecture/costs";
import { ENVIRONMENTS } from "@/lib/pricing/types";
import { WorkbookError, type Grid } from "./read-xlsx";

export type BudgetFile = {
  name: string;
  data: Record<string, { tags: Tags; amounts: Budget }>;
  selected: string;
  overrides: number;
};

// Read editable cells by design ID and role. Never depend on the order of rows
// after sorting in Excel, or on stale cached formula totals.
export function readBudget(sheets: Grid[], name: string): BudgetFile | undefined {
  function table(header: string[]) {
    return sheets.flatMap(grid => {
      const pos = grid.findIndex(row => header.every((key, i) => row[i + 1] === key));
      return pos === -1 ? [] : [grid.slice(pos + 1).filter(row => row[1])];
    });
  }
  const costs = table(["Design ID", "Component", "Cost item", "Sample", "Override", "Budget"]);
  const guidance = table(["Design ID", "Owner", "Cost centre", "Environment"]);
  if (!costs.length && !guidance.length) return;
  function invalid(): never {
    throw new WorkbookError("Use the complete Meridian budget workbook. Keep its IDs, roles and components, enter nonnegative USD amounts with up to two decimal places and check the owner, cost centre and environment.");
  }
  if (costs.length !== 1 || guidance.length !== 1 || guidance[0].length !== catalog.length) invalid();
  const data: BudgetFile["data"] = Object.create(null);
  let overrides = 0;
  for (const [, id, owner, costCenter, environment] of guidance[0]) {
    if (!designFor(id) || data[id] || !owner || owner.length > 120 || !costCenter || costCenter.length > 80 ||
      !ENVIRONMENTS.some(env => env === environment)) invalid();
    data[id] = { tags: { owner, costCenter, environment }, amounts: Object.create(null) };
  }
  for (const [, id, label, role, sample, override] of costs[0]) {
    const resolved = currentRole(id, role);
    const node = designFor(id)?.nodes.find(n => n[0] === label && n[3].includes(resolved));
    const entry = data[id];
    if (!node || !entry || Object.hasOwn(entry.amounts, role) || !sample ||
      budgetAmount(override || sample, 0) === null) invalid();
    entry.amounts[role] = override || sample;
    if (override) overrides++;
  }
  // Accept the complete original eight-line workload or the current nine.
  // Reject a mixture so a renamed role cannot mask a missing cost or override.
  for (const item of catalog) {
    const roles = Object.keys(data[item.id].amounts);
    if (item.id === "serverless-api" && roles.some(role => legacyServerlessRoles.has(role))) {
      if (roles.length !== legacyServerlessRoles.size || !roles.every(role => legacyServerlessRoles.has(role))) invalid();
    } else if (roles.length !== item.lines) invalid();
  }
  const selected = sheets.flat().find(row => row[1] === "Select a design ID")?.[2] || "";
  return { name, data, selected: designFor(selected) ? selected : "private-app", overrides };
}
