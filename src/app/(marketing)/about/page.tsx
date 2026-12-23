import type { Metadata } from "next";
import { AboutPage } from "@/components/about-page";
import { JsonLd } from "@/components/json-ld";
import { ABOUT_FAQS, faqGraph, pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/about",
  title: "How Meridian works · Azure costing and deployment planning",
  description: "Explore ExpressRoute, Azure Virtual Desktop and serverless API diagrams. Build a costing sheet in Azure Pricing Calculator and save the Excel export in Meridian.",
});

export default function Page() {
  return (
    <>
      <JsonLd data={faqGraph(ABOUT_FAQS)} />
      <AboutPage />
    </>
  );
}
