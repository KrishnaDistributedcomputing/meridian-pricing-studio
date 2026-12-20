import type { Metadata } from "next";
import { Landing } from "@/components/landing";
import { JsonLd } from "@/components/json-ld";
import { LANDING_FAQ } from "@/lib/landing-faq";
import { catalog } from "@/lib/architecture/catalog";
import { faqGraph, pageMeta, siteGraph, SITE_NAME, SITE_URL } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/",
  title: SITE_NAME,
  description: `Explore ${catalog.length} Azure architectures, compare VM and AI costs, and review changes to saved estimates using Microsoft’s public Azure retail prices.`,
});

export default function LandingPage() {
  return (
    <>
      <JsonLd data={siteGraph()} />
      <JsonLd data={{ ...faqGraph(LANDING_FAQ), "@id": SITE_URL + "/#faq", about: { "@id": SITE_URL + "/#app" } }} />
      <Landing />
    </>
  );
}
