import Link from "next/link";
import { contactParagraphs } from "@/lib/agent/copy";
import { SUPPORT_EMAIL } from "@/lib/agent/site";

export function ContactPage() {
  return (
    <article className="page guide">
      <div className="kicker">Contact</div>
      <h1>Talk to the people who run Meridian.</h1>
      {contactParagraphs.map((paragraph) => <p key={paragraph.slice(0, 48)}>{paragraph}</p>)}
      <p><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
      <div className="link-row">
        <Link className="btn quiet" href="/feedback">Send product feedback</Link>
        <Link className="btn quiet" href="/about">About</Link>
        <Link className="btn quiet" href="/privacy">Privacy</Link>
        <Link className="btn quiet" href="/guide">Pricing guide</Link>
        <Link className="btn primary" href="/studio">Open the studio</Link>
      </div>
    </article>
  );
}
