import type { Metadata } from "next";
import { Landing } from "@/components/landing";
import { JsonLd } from "@/components/json-ld";
import { LANDING_FAQ } from "@/lib/landing-faq";
import { catalog } from "@/lib/architecture/catalog";
import { costModels } from "@/lib/cost-models/catalog";
import { faqGraph, pageMeta, siteGraph, SITE_NAME, SITE_URL } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/",
  title: SITE_NAME,
  description: `Customize ${costModels.length} Azure cost models with Microsoft’s retail prices. Review itemized costs, save and share quotes, and explore ${catalog.length} animated architectures.`,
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
