import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";

export default function NotFound() {
  return (
    <>
    <main className="page" style={{ maxWidth: 760, margin: "48px auto" }}>
      <div className="kicker">404</div>
      <h1>That page is not on Meridian.</h1>
      <p>
        This address does not match a public page, a VM size, a comparison, or a share link. The response is an HTTP 404.
        If you were looking for a what-if sheet, it may have been removed. If you were looking for a size, open the VM explorer and search the published name.
      </p>
      <p>
        Agents and readers can continue from the product map, the sitemap, and the about page. Those describe what Meridian prices and which URLs are public.
      </p>
      <div className="link-row">
        <Link className="btn primary" href="/">Home</Link>
        <Link className="btn quiet" href="/about">About</Link>
        {/* Plain links: these are files, not pages, so Next must not prefetch them as routes. */}
        <a className="btn quiet" href="/llms.txt">llms.txt</a>
        <a className="btn quiet" href="/sitemap.xml">Sitemap</a>
        <Link className="btn quiet" href="/contact">Contact</Link>
      </div>
    </main>
    <SiteFooter />
  </>
  );
}
