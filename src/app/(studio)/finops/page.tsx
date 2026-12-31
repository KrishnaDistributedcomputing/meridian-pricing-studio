import type { Metadata } from "next";
import styles from "./finops.module.css";

export const metadata: Metadata = {
  title: "FinOps workspace — Meridian",
  description: "Compare saved Azure estimate baselines with tagged actual spend and understand cost variance.",
};

const rows = [
  { service: "Azure Kubernetes Service", detail: "6 × D8as v5 · 730 hours", estimate: "$3,480", actual: "$3,915", change: "+$435", kind: "Usage", note: "More node hours than assumed" },
  { service: "Azure Database for PostgreSQL", detail: "General Purpose · 8 vCores", estimate: "$2,120", actual: "$2,212", change: "+$92", kind: "Price", note: "Rate changed since estimate" },
  { service: "Azure Firewall", detail: "1 instance · 2.4 TB processed", estimate: "$1,640", actual: "$1,711", change: "+$71", kind: "Usage", note: "Traffic above baseline" },
  { service: "Unmapped tagged spend", detail: "2 resources · needs review", estimate: "—", actual: "$1,268", change: "+$1,268", kind: "Unmodelled", note: "Not present in saved estimate" },
];

export default function FinOpsPage() {
  return (
    <main className={styles.page}>
      <div className={styles.demoBanner}><span className={styles.demoDot} /> Showcase data <span>Illustrative figures only · no Azure subscription connected</span></div>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>FINOPS / COST PERFORMANCE</p>
          <h1>Estimate to actuals</h1>
          <p className={styles.lede}>See what changed after deployment, with the original assumptions beside your tagged spend.</p>
        </div>
        <div className={styles.actions}><a className={styles.secondary} href="/estimates">Browse estimates</a><a className={styles.primary} href="/studio">＋ New estimate</a></div>
      </header>
      <section className={styles.toolbar} aria-label="Comparison filters">
        <label>Estimate<select defaultValue="meridian-web-prod"><option value="meridian-web-prod">Meridian web production</option></select></label>
        <label>Period<select defaultValue="90"><option value="90">Last 90 days</option></select></label>
        <label>Currency<select defaultValue="USD"><option value="USD">USD · US dollar</option></select></label>
        <div className={styles.synced}><span /> Actual spend <strong>Sample snapshot · Dec 30, 2026</strong></div>
      </section>
      <section className={styles.metrics} aria-label="Cost comparison summary">
        <article className={styles.metric}><span>Saved estimate</span><strong>$8,240</strong><small>Monthly baseline · Nov 1, 2026</small></article>
        <article className={styles.metric}><span>Tagged actuals</span><strong>$9,106</strong><small>90 day average monthly spend</small></article>
        <article className={styles.metric}><span>Variance</span><strong className={styles.variance}>+$866 <em>+10.5%</em></strong><small>Actuals above baseline</small></article>
        <article className={styles.metric}><span>Attribution coverage</span><strong>92%</strong><small>8% of spend needs mapping</small></article>
      </section>
      <section className={styles.grid}>
        <article className={styles.panel}>
          <div className={styles.panelHead}><div><h2>What changed</h2><p>Monthly baseline compared with actual spend</p></div><span className={styles.periodBadge}>Nov 1 – Dec 30</span></div>
          <div className={styles.chart} role="img" aria-label="Illustrative comparison: estimate 8,240 dollars, actual 9,106 dollars">
            <div className={styles.axis}><span>$10k</span><span>$7.5k</span><span>$5k</span><span>$2.5k</span><span>$0</span></div>
            <div className={styles.plot}><div className={styles.gridlines}><i /><i /><i /><i /><i /></div><div className={styles.bars}>
              <div className={styles.barGroup}><div className={styles.barEstimate}><b>$8,240</b></div><span>Estimate</span></div>
              <div className={styles.barGroup}><div className={styles.barActual}><b>$9,106</b></div><span>Actual</span></div>
            </div></div>
          </div>
          <div className={styles.legend}><span><i className={styles.blueKey} /> Saved baseline</span><span><i className={styles.tealKey} /> Tagged actual</span><span><i className={styles.orangeKey} /> Variance</span></div>
        </article>
        <article className={styles.panel}>
          <div className={styles.panelHead}><div><h2>Resource tag</h2><p>Use this tag to filter actual spend</p></div><span className={styles.tagIcon}>#</span></div>
          <div className={styles.tagCode}><span>MeridianEstimateId</span><b>est-8F2K-2026</b></div>
          <p className={styles.tagHelp}>Apply the same tag to resources in this workload. Resources without it will not appear in this comparison.</p>
          <a className={styles.tagLink} href="/guide">Tagging guidance <span aria-hidden="true">↗</span></a>
        </article>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHead}><div><h2>Variance by component</h2><p>Price and usage changes are separated where the available data supports it.</p></div><span className={styles.viewLabel}>90 day view</span></div>
        <div className={styles.tableWrap}><table>
          <thead><tr><th>Component</th><th>Baseline</th><th>Actual</th><th>Variance</th><th>Likely driver</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.service}><td><strong>{row.service}</strong><small>{row.detail}</small></td><td>{row.estimate}</td><td>{row.actual}</td><td className={styles.cellVariance}>{row.change}</td><td><span className={row.kind === "Unmodelled" ? styles.pillOrange : styles.pill}>{row.kind}</span><small>{row.note}</small></td></tr>)}</tbody>
        </table></div>
        <p className={styles.tableNote}><span>ⓘ</span> Variance attribution is an estimate. Review unmapped costs and confirm billing scope before making decisions.</p>
      </section>
      <footer className={styles.footer}>Estimate ID <strong>est-8F2K-2026</strong><span>Saved Nov 1, 2026 · price snapshot Oct 31, 2026 · West Europe</span><a href="/estimates">Open saved estimate →</a></footer>
    </main>
  );
}
