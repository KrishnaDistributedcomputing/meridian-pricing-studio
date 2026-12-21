import { WorkingCurrency } from "./currency-review";
import Link from "next/link";
import { SOFTWARE_VERSION, createdPhrase, updatedPhrase } from "@/lib/release";

export function SiteFooter({ variant = "public" }: { variant?: "public" | "app" }) {
  const meta = (
    <p className="site-meta">
      <span>Meridian</span>
      <span className="site-meta-dot" aria-hidden="true">·</span>
      <span>Independent Azure pricing studio</span>
      <span className="site-meta-dot" aria-hidden="true">·</span>
      <span>{`v${SOFTWARE_VERSION}`}</span>
      <span className="site-meta-dot" aria-hidden="true">·</span>
      <span>{createdPhrase}</span>
      <span className="site-meta-dot" aria-hidden="true">·</span>
      <span className="site-meta-updated">{updatedPhrase}</span>
    </p>
  );
  if (variant === "app") {
    return <footer className="app-foot">{meta}</footer>;
  }
  return (
    <footer className="foot-band">
      <div className="landing-foot">
        {meta}
        <WorkingCurrency />
        <nav aria-label="Footer">
          <Link href="/demo">Demo</Link>
          <Link href="/about">About</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/feedback">Feedback</Link>
        </nav>
      </div>
    </footer>
  );
}
