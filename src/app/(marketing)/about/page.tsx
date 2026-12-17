import type { Metadata } from "next";
import { AboutPage } from "@/components/about-page";
import { JsonLd } from "@/components/json-ld";
import { ABOUT_FAQS, faqGraph, pageMeta } from "@/lib/agent/site";

export const metadata: Metadata = pageMeta({
  path: "/about",
  title: "About — Meridian",
  description: "How Meridian reads Microsoft's Azure Retail Prices API, which VM sizes it covers, and how a retail estimate differs from an invoice.",
});

export default function Page() {
  return (
    <>
      <JsonLd data={faqGraph(ABOUT_FAQS)} />
      <AboutPage />
    </>
  );
}
