import Link from "next/link";

const FEATURES = [
  {
    title: "Live Retail Pricing",
    body: "Pull current Azure rates across 111+ services, regions, and currencies directly from Microsoft's Retail Prices API.",
    href: "/catalog",
    icon: "M4 16l4.5-5 3.2 3.2L20 6",
  },
  {
    title: "Sheets & Calculator Exports",
    body: "Build multi-line estimates for each customer, or import Azure Pricing Calculator .xlsx workbooks with their costing URLs.",
    href: "/estimates",
    icon: "M6 4.5h8.5L19 9v10.5H6zM14.5 4.5V9H19M8.5 13h7M8.5 16h5",
  },
  {
    title: "Reservations & Team Governance",
    body: "Compare PAYG, 1-year and 3-year RIs, and Hybrid Benefit with role-based sharing and audit trails.",
    href: "/guide",
    icon: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16.5 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3.5 19.5c.6-2.6 2.6-4 4.5-4s3.9 1.4 4.5 4M14 15.6c1.5-.4 3.2.2 4.2 1.6.8 1.1 1.1 2.3 1.1 3.3",
  },
];

export function Landing() {
  return (
    <>
      <section className="hero home-hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <Link className="home-eyebrow" href="/catalog">Live Azure Retail Prices API</Link>
            <h1>Azure pricing, structured.</h1>
            <p className="hero-lead">Model multi-resource Azure bills of material, compare regions and reservations, and archive Azure Pricing Calculator exports.</p>
            <div className="hero-auth">
              <Link className="btn primary home-cta" href="/studio">Start an estimate</Link>
              <Link className="btn home-outline" href="/catalog">Browse Catalog</Link>
            </div>
          </div>
        </div>
      </section>
      <section className="landing-section landing-features" aria-label="Features">
        <div className="feature-list value-list">
          {FEATURES.map((feature) => (
            <Link key={feature.title} href={feature.href} className="feature value-card">
              <span className="value-badge" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d={feature.icon} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <h2>{feature.title}</h2>
              <p>{feature.body}</p>
              <span className="value-arrow" aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
