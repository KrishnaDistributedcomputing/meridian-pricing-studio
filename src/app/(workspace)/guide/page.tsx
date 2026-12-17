import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { GUIDE_FAQS, faqGraph, pageMeta } from "@/lib/agent/site";
import { formatMoney, formatPercent } from "@/lib/format";
import { costLine, costSheet } from "@/lib/pricing/engine";
import { blankDocument, type BomLine, type PricingModel } from "@/lib/pricing/types";

export const metadata: Metadata = pageMeta({
  path: "/guide",
  title: "Pricing guide — Meridian",
  description: "How Meridian prices pay as you go, reservations, savings plans, Hybrid Benefit, the 730-hour month, and supporting Azure meters from the public Retail Prices API.",
});

const SNAPSHOT = "Canada Central, Standard_D4s_v5 Linux, captured from the Retail Prices API: $0.214 per hour pay as you go, savings plan $0.1456484 (1 year) and $0.0976054 (3 years), low priority $0.0428, reservation commitments $1,157 (1 year) and $2,221 (3 years).";
const DOC = { eaDiscountPct: 0, devTest: false, hybridBenefit: false };

const MODELS: { model: PricingModel; label: string; pick: string }[] = [
  { model: "payg", label: "Pay as you go", pick: "Short work, a size you may change, or anything you have not committed to." },
  { model: "ri-1", label: "1-year reserved instance", pick: "The same size and region will run for the year. The commitment is locked to that SKU and region." },
  { model: "ri-3", label: "3-year reserved instance", pick: "A steady production size. The longer term is a larger retail reduction on this snapshot." },
  { model: "sp-1", label: "1-year savings plan", pick: "Steady compute spend that may move across sizes. It is an hourly spend commitment, not a single SKU." },
  { model: "sp-3", label: "3-year savings plan", pick: "The same idea as a 1-year plan, with a deeper published hourly rate on this snapshot." },
  { model: "spot", label: "Spot", pick: "Work Azure can interrupt. There is no capacity promise." },
  { model: "low", label: "Low priority", pick: "The older preemptible meter, when Microsoft still publishes one for the size." },
];

function sample(model: PricingModel, quantity = 2): BomLine {
  return {
    id: model,
    kind: "vm",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    role: "Application servers",
    group: "",
    notes: "",
    region: "canadacentral",
    quantity,
    hoursPerMonth: 730,
    model,
    riBilling: "monthly",
    hybridBenefit: false,
    spec: "Standard_D4s_v5, Linux",
    sku: "Standard_D4s_v5",
    prices: {
      standard: { unit: "hour", payg: 0.214, low: 0.0428, sp1: 0.1456484, sp3: 0.0976054, ri1: 1157, ri3: 2221 },
    },
    components: [],
    pricedCurrency: "USD",
    priceSource: "snapshot",
    pricedAt: "2026-12-17",
    draft: {},
  };
}

function money(model: PricingModel, field: "monthly" | "upfront" | "tco3y") {
  return formatMoney(costLine(sample(model), DOC)[field], "USD");
}

export default function GuidePage() {
  const sheet = blankDocument({
    currency: "USD",
    eaDiscountPct: 15,
    supportPlan: "standard",
    items: [sample("ri-3")],
  });
  const cost = costSheet(sheet);
  const payg = costLine(sample("payg", 1), DOC).monthly;
  return (
    <article className="page guide">
      <JsonLd data={faqGraph(GUIDE_FAQS)} />
      <div className="kicker">How the pricing engine works</div>
      <h1>Every number has a reason.</h1>
      <p>
        Meridian reads Microsoft’s public Retail Prices API and turns those meters into a project bill of materials.
        USD is the currency Microsoft publishes as authoritative. CAD, EUR, GBP, AUD, JPY, and INR are live estimates from the same API.
      </p>

      <h2>Commitment &amp; Discount Models</h2>
      <p>
        Pay as you go has no term. A reserved instance is a 1-year or 3-year commitment for one size in one region.
        A compute savings plan is an hourly spend commitment you can move across eligible compute. Spot and low priority trade a lower rate for the chance that Azure reclaims the capacity.
        Microsoft’s own pages describe reserved instances as saving up to about 72 percent versus pay as you go when Hybrid Benefit is included, and savings plans up to about 65 percent. Those are ceilings, not a rate Meridian applies.
        The table uses one published snapshot. Another size or region will differ.
      </p>
      <p>{SNAPSHOT}</p>
      <div className="table-wrap card flat">
        <table className="data">
          <thead>
            <tr>
              <th>Model</th>
              <th>One D4s v5, 730 hours</th>
              <th>Versus pay as you go</th>
              <th>When to pick it</th>
            </tr>
          </thead>
          <tbody>
            {MODELS.map((item) => {
              const monthly = costLine(sample(item.model, 1), DOC).monthly;
              const ratio = item.model === "payg" || payg <= 0 ? null : (payg - monthly) / payg;
              return (
                <tr key={item.model}>
                  <td>{item.label}</td>
                  <td>{formatMoney(monthly, "USD")}</td>
                  <td>{item.model === "payg" ? "Baseline" : formatPercent(ratio)}</td>
                  <td>{item.pick}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card example">
        <p>Two machines, 730 hours, no enterprise discount:</p>
        <p>Pay as you go is <strong>{money("payg", "monthly")}</strong> a month. That is 0.214 × 730 × 2.</p>
        <p>A 3-year reservation billed monthly is <strong>{money("ri-3", "monthly")}</strong> a month, which is 2,221 × 2 ÷ 36. The same reservation paid upfront is <strong>{formatMoney(costLine({ ...sample("ri-3"), riBilling: "upfront" }, DOC).upfront, "USD")}</strong> now.</p>
        <p>A 3-year savings plan is <strong>{money("sp-3", "monthly")}</strong> a month.</p>
      </div>

      <h2>Azure Hybrid Benefit (AHB)</h2>
      <p>
        Windows Server and SQL Server include a license in the retail meter. With Software Assurance, or an eligible subscription, Azure Hybrid Benefit prices that compute without the OS or SQL license uplift.
        Meridian does this by switching to the Hybrid Benefit price book when Microsoft publishes one for the meter. A Linux line has no Windows license in the meter, so turning Hybrid Benefit on does nothing to it.
        Dev/Test removes the same license for eligible subscriptions. If both are on, Meridian removes the license once. They do not stack.
      </p>

      <h2>Monthly Formula &amp; Hours</h2>
      <p>
        The default month is 730 hours, which is 24 × 365 ÷ 12. Pay as you go, spot, and low priority are the hourly rate times those hours times quantity.
        A reservation’s retail price is the full term. One year is divided by 12 for a month and by 8,760 for an hour. Three years is divided by 36 and by 26,280.
        Monthly reservation billing shows upfront $0 and the amortized amount each month. Upfront billing shows the whole commitment now.
      </p>
      <p>
        A non-production 10×5 schedule is the hours you type on the line. Ten hours a day for 22 weekdays is 220 hours. Ten hours × 5 days × 52 weeks ÷ 12 months is about 216.7 hours. Either figure is a planning choice. Meridian multiplies the rate by the hours on the sheet. It does not assume 730 when you set another number.
      </p>
      <p>
        Burstable B-series sizes earn CPU credits while they are quiet and spend them when they are busy. The retail meter is still that size’s hourly rate times hours. Credits change how much CPU the machine can use. They are not a second discount.
        Constrained names such as Standard_E4-2s_v5 and the broader <code>-2s</code> / <code>-4s</code> pattern keep the parent size’s memory and run fewer active vCPUs. Windows and SQL license meters, when Microsoft publishes them for that name, follow the active cores, so the license uplift is the constrained size’s meter rather than the full parent. Meridian prices the published <code>armSkuName</code>.
      </p>

      <h2>Hidden &amp; Supporting Costs</h2>
      <p>
        The VM hourly price does not include the disks, the network path, or the private endpoint. Add those as their own lines. Meridian prices them from the same Retail Prices API when the meter is published. A missing meter stays unpriced. It is never treated as free.
      </p>
      <div className="model-grid">
        <article className="card pad">
          <h3>Managed disks</h3>
          <p>Standard HDD, Standard SSD, and Premium SSD are sized monthly SKUs. Premium SSD v2 and Ultra Disk add capacity, IOPS, and throughput as separate meters.</p>
        </article>
        <article className="card pad">
          <h3>Bandwidth egress</h3>
          <p>Internet egress is a tiered Bandwidth meter. The first block of outbound data is often $0 on the public list, and later gigabytes step up. Inter-region transfer is a different meter.</p>
        </article>
        <article className="card pad">
          <h3>VNet peering</h3>
          <p>Peering is charged per GB in each direction. Traffic inside one region and traffic across regions are different meters. The VM price does not include either.</p>
        </article>
        <article className="card pad">
          <h3>NAT Gateway</h3>
          <p>A NAT gateway has an hourly resource charge plus a data-processed meter. Outbound internet through the gateway is not the same line as the VM’s compute.</p>
        </article>
        <article className="card pad">
          <h3>Load Balancer and Application Gateway</h3>
          <p>Standard Load Balancer includes rule and data-processed charges. Application Gateway adds gateway hours and capacity units. WAF is its own meter.</p>
        </article>
        <article className="card pad">
          <h3>Private Link</h3>
          <p>A private endpoint is an hourly charge per endpoint, plus data processed. Two endpoints are two hourly meters, not a property of the VM size.</p>
        </article>
      </div>

      <h2>Retail List vs EA/MCA Pricing &amp; Live Data Source</h2>
      <p>
        Meridian queries <code>https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview</code> with <code>currencyCode</code>, <code>meterRegion=primary</code>, and an OData filter on <code>serviceName</code>, <code>armRegionName</code>, and <code>armSkuName</code>.
        It follows <code>NextPageLink</code> only while the link stays on prices.azure.com.
        That response is retail list. An Enterprise Agreement or Microsoft Customer Agreement price is not in the public file.
      </p>
      <p>
        USD is requested directly. CAD, EUR, GBP, and the other supported currencies are requested from the same API. When a support fee has to move from USD, the ratio is the live East US Standard_D2s_v5 Linux pay-as-you-go price in that currency divided by the USD price. If that ratio cannot be read, the sheet says the exchange rate is unavailable and does not invent one.
      </p>
      <p>
        The sheet’s EA / MCA field, from 0 to 50 percent, is applied after the meter is chosen and after Hybrid Benefit or Dev/Test. It discounts Azure usage, including reservations and savings plans. Support is a fixed published fee added after the discount: Basic $0, Developer $29, Standard $100, Professional Direct $1,000 per month in USD. An enterprise contract can price support differently. Meridian does not pretend the public API already contains a private discount.
      </p>
      <div className="card example">
        <p>With a 15% enterprise discount and Standard support at $100, the two-machine 3-year reservation is <strong>{formatMoney(cost.monthly, "USD")}</strong> a month. The discount hits the Azure charge only. Support is added after it. The 3-year total for this reservation, plus support, is <strong>{formatMoney(cost.tco3y, "USD")}</strong>.</p>
      </div>

      <h2>What a line is</h2>
      <p>
        A line is one role in the estate: a VM group, a disk, a node pool, a database, or any other meter. A line can carry bundled parts.
        You edit the role name. The specification stays in plain language, with the meter names behind the tooltip.
      </p>
      <ol>
        <li>Pick the meter that matches the payment model.</li>
        <li>If Hybrid Benefit or Dev/Test applies, use the license-removed rate once.</li>
        <li>Extend the rate by hours and quantity. Tiered meters fill each bracket before the next.</li>
        <li>Apply the enterprise discount to Azure usage.</li>
        <li>Add support. Support is not discounted.</li>
      </ol>

      <h2>Questions</h2>
      {GUIDE_FAQS.map((item) => (
        <section key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </section>
      ))}
    </article>
  );
}
