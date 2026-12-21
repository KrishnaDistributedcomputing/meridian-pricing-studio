/**
 * Capacity design advice for a VM line, from Microsoft's Well-Architected guide
 * "How to design for capacity resilience":
 * https://learn.microsoft.com/azure/well-architected/design-guides/capacity-resilience
 *
 * The advice is picked from the line itself (commitment, quantity, hours, VM family), so a
 * sheet shows only what applies to that line.
 */
import { billedHours, pickBook, wantsHybridBenefit } from "./pricing/engine";
import { MODEL_LABEL, type BomLine } from "./pricing/types";

export const CAPACITY_GUIDE_URL = "https://learn.microsoft.com/azure/well-architected/design-guides/capacity-resilience";

export type CapacityTip = { title: string; detail: string; href?: string };

const LEARN = "https://learn.microsoft.com/azure";

/** Whole vCPUs for one VM, when the size name says so (D4s_v5 → 4). */
export function vcpusOf(sku: string | null | undefined): number | null {
  const match = /^Standard_[A-Z]+(\d+)/i.exec(sku ?? "");
  return match ? Number(match[1]) : null;
}

function isGpu(sku: string | null | undefined): boolean {
  return /^Standard_N[A-Z]/i.test(sku ?? "");
}

export function capacityTips(line: Pick<BomLine, "sku" | "quantity" | "model" | "hoursPerMonth">): CapacityTip[] {
  const tips: CapacityTip[] = [];
  const perVm = vcpusOf(line.sku);
  const vcpus = perVm ? perVm * Math.max(line.quantity, 0) : null;
  const committed = line.model === "ri-1" || line.model === "ri-3" || line.model === "sp-1" || line.model === "sp-3";

  tips.push({
    title: "Quota is not capacity",
    detail: `Quota lets the subscription ask for${vcpus ? ` ${vcpus.toLocaleString()} vCPUs` : " these cores"}; it does not guarantee the hardware is free in the region or zone. Raise quota early, then confirm the size is offered in every zone you plan to use.`,
    href: `${LEARN}/quotas/view-quotas`,
  });

  if (committed) {
    tips.push({
      title: "Reservations and savings plans lower price, not risk",
      detail: "A reserved instance or savings plan discounts the rate but does not hold capacity. For a critical workload add an on-demand capacity reservation; the reservation discount applies to it too.",
      href: `${LEARN}/virtual-machines/capacity-reservation-overview`,
    });
  } else if (line.model === "spot") {
    tips.push({
      title: "Spot can be taken back",
      detail: "Spot uses spare capacity and is evicted when Azure needs it. Keep it for interruptible work and price a pay-as-you-go or reserved fallback for anything that must run.",
      href: `${LEARN}/virtual-machines/spot-vms`,
    });
  } else if (line.hoursPerMonth >= 500) {
    tips.push({
      title: "Always-on: commit and secure",
      detail: "This line runs most of the month at pay-as-you-go. Forecast it, buy a reservation or savings plan for the steady part, and use a capacity reservation if a failed scale-out would hurt the business.",
      href: `${LEARN}/virtual-machines/capacity-reservation-overview`,
    });
  }

  tips.push({
    title: "Capacity reservations cost money while idle",
    detail: "An on-demand capacity reservation bills at the pay-as-you-go rate for every reserved VM, used or not. Reserve where running short would cost more, and share the reservation group across subscriptions so it is not hoarded.",
    href: `${LEARN}/virtual-machines/capacity-reservation-group-share`,
  });

  tips.push({
    title: "Do not pin to one size",
    detail: `List two or three compatible sizes${line.sku ? ` besides ${line.sku}` : ""} and deploy with Virtual Machine Scale Sets in flexible mode, AKS node auto-provisioning or Azure Compute Fleet, so a constrained size does not block a deployment.`,
    href: `${LEARN}/azure-compute-fleet/overview`,
  });

  tips.push({
    title: "Spread across zones and regions",
    detail: "Avoid pinning to one zone; two zones can meet the VM SLA. Plan at least three regions for business-critical workloads (four or more for large enterprises), and do not rely on the paired region alone to absorb failover.",
    href: `${LEARN}/reliability/availability-zones-overview`,
  });

  if ((vcpus ?? 0) >= 500 || line.quantity >= 50) {
    tips.push({
      title: "Provision in phases",
      detail: `For a request this size${vcpus ? ` (${vcpus.toLocaleString()} vCPUs)` : ""}, ask in stages of about 25% instead of all at once, and finalise capacity at least eight weeks before go-live.`,
    });
  }

  if (isGpu(line.sku)) {
    tips.push({
      title: "GPU sizes are often constrained",
      detail: "High-demand GPU families can be short in a region while others are free. Confirm availability with Microsoft through a support case early, and keep an alternative size and region ready.",
    });
  }

  tips.push({
    title: "Watch quota before it runs out",
    detail: "Set quota alerts at 70%, 85% and 95%, treat allocation failures as an early signal, and include surge capacity for upgrades, failover and scale-set or AKS surge in the forecast.",
    href: `${LEARN}/quotas/how-to-guide-monitoring-alerting`,
  });

  return tips;
}

const RATE_KEY = { payg: "payg", spot: "spot", low: "low", "sp-1": "sp1", "sp-3": "sp3", "ri-1m": "rim", "ri-1": "ri1", "ri-3": "ri3" } as const;

/**
 * How a VM line's monthly cost is reached, step by step, in the sheet's currency:
 * which price book, the rate, hours and quantity, then the agreement discount.
 */
export function costSteps(
  line: Pick<BomLine, "prices" | "model" | "hoursPerMonth" | "quantity" | "hybridBenefit" | "riBilling">,
  sheet: { eaDiscountPct: number; devTest: boolean; hybridBenefit: boolean },
  money: (value: number) => string,
): string[] {
  const hybrid = wantsHybridBenefit(sheet.hybridBenefit, line.hybridBenefit);
  const book = pickBook(line.prices, hybrid, sheet.devTest, line.model);
  const bookName = book === line.prices.ahb ? "Azure Hybrid Benefit rates (no Windows or SQL licence)" : book === line.prices.devtest ? "Dev/Test rates (no Windows licence)" : "standard retail rates";
  const rate = book[RATE_KEY[line.model]];
  const steps = [`Price book: ${bookName}, from the Microsoft Retail Prices API.`];
  if (rate == null || !Number.isFinite(rate)) return [...steps, `No published ${MODEL_LABEL[line.model]} rate for this size in this region.`];
  if (line.model === "ri-1m" || line.model === "ri-1" || line.model === "ri-3") {
    const months = line.model === "ri-1m" ? 1 : line.model === "ri-1" ? 12 : 36;
    steps.push(`${MODEL_LABEL[line.model]}: ${money(rate)} per VM for the term ÷ ${months} months × ${line.quantity} VMs = ${money((rate * line.quantity) / months)} a month${line.riBilling === "upfront" ? ", paid upfront" : ""}. The rate applies whether the VM runs or not.`);
  } else {
    const hours = billedHours(line.model, line.hoursPerMonth);
    steps.push(`${MODEL_LABEL[line.model]} at ${money(rate)} an hour × ${hours} hours × ${line.quantity} VMs = ${money(rate * hours * line.quantity)} a month.`);
    if (line.model.startsWith("sp-")) steps.push("The plan commits to spending each hour, including hours when this VM is off.");
  }
  if (book.commitmentLicenseHourly && (line.model.startsWith("ri-") || line.model.startsWith("sp-"))) {
    steps.push(`Add Windows Server at ${money(book.commitmentLicenseHourly)} an hour × ${line.hoursPerMonth} runtime hours × ${line.quantity} VMs = ${money(book.commitmentLicenseHourly * line.hoursPerMonth * line.quantity)} per month.`);
  }
  if (sheet.eaDiscountPct > 0) steps.push(`Less the ${sheet.eaDiscountPct}% agreement discount.`);
  steps.push("Disks, backup and Site Recovery are priced as their own lines or parts of this line.");
  return steps;
}
