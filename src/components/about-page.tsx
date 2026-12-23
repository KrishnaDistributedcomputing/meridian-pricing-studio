import Link from "next/link";
import styles from "./meridian-flow.module.css";
import { walkthroughs } from "./meridian-library";
import { MeridianFlow } from "./meridian-flow";
import { ABOUT_FAQS } from "@/lib/agent/site";
import { SharedSizeLinks } from "./shared-sizes";

export function AboutPage() {
  return (
    <main>
      <MeridianFlow models={walkthroughs} />
      <AboutDetails />
    </main>
  );
}

function AboutDetails() {
  return (
    <article className="page guide about">
      <nav aria-label="About page sections" className={styles.topics}>
        <a href="#studio-tools">Studio tools</a>
        <a href="#vm-sizes">VM sizes</a>
        <a href="#pricing-method">How pricing works</a>
        <a href="#questions">Questions</a>
      </nav>
      <h2>Who it is built for</h2>
      <div className="about-grid">
        <article>
          <h3>Cloud and solutions architects</h3>
          <p>People who need a bill of materials while the design is still moving, with regions, sizes, and commitments in the same view.</p>
        </article>
        <article>
          <h3>FinOps and cloud economics</h3>
          <p>Teams who have to explain list price, commitment, and the gap between a retail quote and a contract invoice.</p>
        </article>
        <article>
          <h3>Engineering and platform leaders</h3>
          <p>Owners who want utilization, licensing, disks, and egress on the estimate, so the number survives a design review.</p>
        </article>
        <article>
          <h3>Microsoft partners and consultants</h3>
          <p>Practices preparing a customer BOM they can share, print, or export without handing over the working sheet.</p>
        </article>
      </div>

      <h2 id="studio-tools" className={styles.topic}>What the studio does</h2>
      <div className={styles.tools}>
        <Link href="/studio">
          <h3>Build an estimate</h3>
          <p>Choose Azure services, set quantities and review the draft bill of materials.</p>
          <span>Open the studio →</span>
        </Link>
        <Link href="/compare/Standard_D4s_v5-vs-Standard_D8s_v5">
          <h3>Compare VM sizes</h3>
          <p>Check CPU, memory, disks and regional rates for two sizes side by side.</p>
          <span>Compare D4s v5 and D8s v5 →</span>
        </Link>
        <Link href="/estimates">
          <h3>Review customer costs</h3>
          <p>Upload the Excel export from Azure Pricing Calculator and compare it with a previous version.</p>
          <span>Open saved estimates →</span>
        </Link>
        <Link href="/guide">
          <h3>Understand Azure pricing</h3>
          <p>Check how usage, licences and commitments affect the cost of a workload.</p>
          <span>Read the pricing guide →</span>
        </Link>
      </div>

      <h2 id="vm-sizes" className={styles.topic}>Which VM sizes are covered</h2>
      <p>Try the VM explorer with <Link href="/vm/Standard_D4s_v5">Standard_D4s_v5</Link> to check specifications and regional prices.</p>
      <p>
        Meridian prices every virtual machine name Microsoft publishes. The Retail Prices request uses that exact <code>armSkuName</code>. The directory in search is a map of common sizes, including the shared and burstable families below. It is not a shortlist that the API refuses to go beyond. Type any other published name and the explorer loads it with a live Retail Prices lookup.
      </p>
      <div className="about-grid">
        <article>
          <h3>Burstable CPU credits</h3>
          <p>The original B-series (B1s, B1ls, B1ms, B2s, B2ms, B4ms, B8ms, and the larger B12ms through B20ms) plus Bsv2, Basv2, and Bpsv2 earn credits while idle and spend them under load. An empty bucket holds the processor at its baseline. A dedicated D, E, F, M, or NC core does not use that bucket.</p>
        </article>
        <article>
          <h3>Shared-core and constrained sizes</h3>
          <p>Av2 (A1_v2 through A8_v2, and the Am_v2 memory sizes) is the entry family for dev and test. Constrained names such as <Link href="/vm/Standard_E4-2s_v5">Standard_E4-2s_v5</Link> keep the memory and disk profile of the larger size and run fewer active vCPUs. License the active count.</p>
        </article>
      </div>
      <SharedSizeLinks />

      <h2 id="pricing-method" className={styles.topic}>How a price is read</h2>
      <p>
        Every retail number starts as a live query to Microsoft’s public Azure Retail Prices API:
      </p>
      <pre>
        <code>https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview</code>
      </pre>
      <p>
        The request asks for the primary meter region. Currency is the <code>currencyCode</code> query parameter. The OData <code>$filter</code> names the service, the region, and the SKU:
      </p>
      <pre>
        <code>{`serviceName eq 'Virtual Machines'
and armRegionName eq 'canadacentral'
and armSkuName eq 'Standard_D4s_v5'`}</code>
      </pre>
      <p>
        Microsoft returns a page of meters and a <code>NextPageLink</code>. Meridian follows that link only when it stays on <code>prices.azure.com</code>, up to eight pages, and stops when the link is absent. Each item is kept only while its effective dates include today.
      </p>
      <p>The same response mixes several purchasing models. Meridian sorts them by the item’s type and by the meter name:</p>
      <ul>
        <li><strong>Consumption</strong> is pay as you go. The retail price is an hourly, daily, monthly, or usage rate.</li>
        <li><strong>Reservation</strong> is the full 1-year or 3-year term. A monthly view divides that commitment by 12 or 36. An hourly view divides it by 8,760 or 26,280.</li>
        <li><strong>Savings plans</strong> arrive on the consumption meter as 1-year and 3-year hourly rates. They are a spend commitment you can move, not a size locked to one region.</li>
        <li><strong>Spot</strong> and <strong>low priority</strong> are consumption meters whose name says so. They are cheaper because Azure can reclaim the capacity.</li>
        <li><strong>Dev/Test</strong> meters are stored separately. Hybrid Benefit and Dev/Test each remove a Windows or SQL license once. They do not stack.</li>
      </ul>
      <p>
        Linux and Windows are separate products in the same response. A product name that contains “Windows” is the Windows meter. Everything else on that SKU is treated as the base Linux rate. Hybrid Benefit prices Windows compute from that Linux rate, because the license is already owned.
      </p>
      <p>
        USD is the currency Microsoft publishes as authoritative, and Meridian requests it directly. CAD, EUR, GBP, AUD, JPY, INR, CHF, BRL, SGD, SEK, NOK and NZD are requested from the same API. When a support fee has to move from USD, the ratio is the live East US <code>Standard_D2s_v5</code> Linux pay-as-you-go price in that currency divided by the USD price. The quote says when a figure was converted from USD retail. If that ratio cannot be read, the sheet says the exchange rate is unavailable and does not invent one.
      </p>
      <p>
        Hardware context is labeled the same way. A memory size or other figure taken from a curated catalog is marked catalog. Disk IOPS, throughput, NIC counts, and anything inferred from the series pattern are marked derived. A derived figure is a sizing hint. It is not a Microsoft invoice line.
      </p>

      <h2>What makes an estimate realistic</h2>
      <h3>Hours and utilization</h3>
      <p>
        The default month is 730 hours, which is 24 × 365 ÷ 12. That is a machine running all month. A dev/test duty cycle can be set lower, for example 160 hours. Pay as you go, spot, and low priority are the hourly rate times hours times quantity. A reservation is the term commitment, whether or not the machine is busy.
      </p>
      <h3>Operating system and licensing</h3>
      <p>
        The Windows meter includes the license. Linux does not. Azure Hybrid Benefit applies when you already hold Windows Server or SQL Server licenses with Software Assurance: Meridian prices that compute from the license-removed rate. Turning Hybrid Benefit on for a Linux line changes nothing, because there is no license in that meter.
      </p>
      <h3>Storage beyond the VM</h3>
      <p>
        A virtual machine price does not include its disks. OS disks and data disks are their own meters: Standard HDD, Standard SSD, Premium SSD, Premium SSD v2, and Ultra Disk. Premium SSD v2 is priced from the provisioned size, IOPS, and throughput you set. Snapshots, backup, and storage transactions are further meters. Add them when the design uses them. Ultra Disk and Premium SSD v2 are not offered in every region, and Premium SSD v2 is an availability-zone disk.
      </p>
      <h3>Networking and data transfer</h3>
      <p>
        Inbound internet transfer is not a bandwidth charge on the public list. Outbound internet egress uses the tiered Standard Data Transfer Out meters. Microsoft’s published list prices the first 100 GB of outbound transfer in a month at no charge for a billing account; Meridian fills each published bracket, including that free bracket, before the next. Same-region and global VNet peering, traffic between availability zones, NAT Gateway, and Private Link are separate meters with their own rates. Internet egress and inter-region transfer are first-class lines on a VM. The others belong on the sheet when the architecture uses them.
      </p>
      <h3>Retail list versus the contract</h3>
      <p>
        The Retail Prices API is the public list. An Enterprise Agreement, a Microsoft Customer Agreement, or a CSP partner price can be lower. Credits and regional taxes are outside the list too. Meridian can apply an enterprise discount of 0 to 50 percent to Azure usage, including reservations and savings plans. Support is a published monthly fee and is not discounted. The invoice still follows the contract and the usage Azure records.
      </p>

      <h2>Why the same design prices differently later</h2>
      <h3>Meters and exchange rates move</h3>
      <p>
        Microsoft can update rates and retire sizes. When a Meridian quote supports a price refresh, review changes before saving. An uploaded Excel export is a snapshot. To update it, export a new workbook from Azure Pricing Calculator, then compare and save it under Versions.
      </p>
      <h3>The purchasing model changes the meter</h3>
      <p>
        Pay as you go, a 1-year or 3-year reservation, a 1-year or 3-year savings plan, and Spot are different prices for the same size. Microsoft describes reservations as up to about 72 percent below pay-as-you-go compute, and Spot as up to about 90 percent below list, with the risk that the capacity is reclaimed. Meridian does not apply those percentages. It uses the retail price on the meter you selected. A savings plan can move across eligible families and regions. A reservation stays with the size and region.
      </p>
      <h3>Region and geography</h3>
      <p>
        The same SKU often differs by 20 percent or more from one Azure region to another, and the gap can be wider. East US, Canada Central, and Brazil South are a useful three-way check. The explorer lists the live rates so the spread is visible. Some disk tiers, including Ultra Disk and Premium SSD v2, exist only in certain regions or only inside a zone.
      </p>
      <h3>Generation and silicon</h3>
      <p>
        Moving from <code>Dsv5</code> to <code>Dsv6</code>, or from Intel to AMD <code>Dasv5</code> or Arm <code>Dpsv5</code>, changes the price per vCPU, the memory ratio, and the bandwidth limit. The comparison view is there so that shift is a price, not a guess.
      </p>
      <h3>The workload changes shape</h3>
      <p>
        Autoscale schedules, a second zone or region for resilience, and a choice between disk burst and provisioned IOPS all add meters. A single VM hourly rate will not carry those. Put them on the sheet as their own lines.
      </p>

      <h2>Independence and access</h2>
      <div className="about-callout">
        <p>
          Meridian (<a href="https://pricing.azuretools.wiki">pricing.azuretools.wiki</a>) is an independent FinOps workspace built by the AzureTools.wiki team. It uses publicly published Microsoft Azure retail pricing data. It is not an official Microsoft product. A Meridian total is a retail estimate. The invoice depends on your Enterprise Agreement, Microsoft Customer Agreement, or partner terms, and on actual usage.
        </p>
      </div>
      <p>
        Sheets are private to the account that owns them. Passwords are at least 12 characters. A reset link expires in 30 minutes and works once. Sign-in attempts are counted in Postgres, so the limit holds across servers. Administrators manage accounts. Anyone with a sheet can share it with another account, or issue a read-only link that expires after 90 days and can be revoked sooner.
      </p>
      <h2 id="questions" className={styles.topic}>Questions</h2>
      {ABOUT_FAQS.map((item) => (
        <details key={item.question} className={styles.question}>
          <summary>{item.question}</summary>
          <p>{item.answer}</p>
        </details>
      ))}
      <div className="link-row">
        <a className="btn quiet" href="#how-it-works">Back to diagram ↑</a>
        <Link className="btn quiet" href="/">Home</Link>
        <Link className="btn quiet" href="/guide">Pricing guide</Link>
        <Link className="btn primary" href="/studio">Open the studio</Link>
        <Link className="btn quiet" href="/login">Sign in</Link>
      </div>
    </article>
  );
}
