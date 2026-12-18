import Link from "next/link";
import { regionLabel } from "@/lib/azure/regions";
import { TEMPLATE_CATEGORIES, templateList } from "@/lib/templates";

const LAUNCH = [
  { href: "/studio", title: "Open Studio", detail: "Start a new estimate or return to a saved bill of materials." },
  { href: "/catalog", title: "Browse VM catalog", detail: "Search services and products, then price a size from the live catalog." },
  { href: "/compare/Standard_D4s_v5-vs-Standard_D8s_v5", title: "Compare VMs", detail: "Put two sizes side by side, including burstable and constrained cores." },
  { href: "/guide", title: "AI / FinOps guide", detail: "Read how reservations, Hybrid Benefit, hours, and supporting meters are calculated." },
];

export function OverviewDashboard() {
  return (
    <div className="page overview-page">
      <header className="page-head">
        <div>
          <div className="kicker">Workspace</div>
          <h1>Workspace overview</h1>
          <p>Open Studio, compare sizes, or start from a sample architecture.</p>
        </div>
      </header>

      <h2>Quick launch</h2>
      <section className="launch-grid">
        {LAUNCH.map((item) => (
          <Link key={item.href} href={item.href} className="card pad launch-card">
            <strong>{item.title}</strong>
            <span>{item.detail}</span>
          </Link>
        ))}
      </section>

      <h2>Sample architectures</h2>
      {TEMPLATE_CATEGORIES.map((category) => {
        const items = templateList().filter((item) => item.category === category.id);
        if (!items.length) return null;
        return (
          <section key={category.id} aria-labelledby={`samples-${category.id}`}>
            <h3 id={`samples-${category.id}`} className="kicker">{category.label} · {items.length}</h3>
            <div className="launch-grid">
              {items.map((item) => (
                <article key={item.id} className="card pad">
                  <div className="kicker">{regionLabel(item.region)} · {item.lines} lines</div>
                  <h3>{item.name}</h3>
                  <p>{item.summary}</p>
                  <Link className="btn quiet" href={`/studio?template=${item.id}`}>Open in Studio</Link>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
