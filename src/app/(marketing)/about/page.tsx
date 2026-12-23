import type { Metadata } from "next";
import { AboutPage } from "@/components/about-page";
import { JsonLd } from "@/components/json-ld";
import { ABOUT_FAQS, faqGraph, pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/about",
  title: "How Meridian works · Azure costing and deployment planning",
  description: "Explore 55 Azure architectures in eight workload groups. Trace service costs, compare usage, and build your customer costing sheet in Azure Pricing Calculator.",
});

export default function Page() {
  return (
    <>
      <JsonLd data={faqGraph(ABOUT_FAQS)} />
      <AboutPage />
    </>
  );
}
