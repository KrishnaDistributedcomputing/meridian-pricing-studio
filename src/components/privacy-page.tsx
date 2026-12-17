import Link from "next/link";
import { privacyParagraphs } from "@/lib/agent/copy";
import { SUPPORT_EMAIL } from "@/lib/agent/site";

export function PrivacyPage() {
  return (
    <article className="page guide">
      <div className="kicker">Privacy</div>
      <h1>What Meridian stores, and what it sends.</h1>
      {privacyParagraphs.map((paragraph) => <p key={paragraph.slice(0, 48)}>{paragraph}</p>)}
      <p>Questions: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
      <div className="link-row">
        <Link className="btn quiet" href="/contact">Contact</Link>
        <Link className="btn quiet" href="/about">About</Link>
        <Link className="btn primary" href="/">Home</Link>
      </div>
    </article>
  );
}
