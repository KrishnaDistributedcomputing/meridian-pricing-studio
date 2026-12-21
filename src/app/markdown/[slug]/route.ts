import { readFile } from "node:fs/promises";
import path from "node:path";
import { SITE_URL } from "@/lib/agent/site";
import { DOCS } from "@/lib/docs-index";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => DOCS.map(({ slug }) => ({ slug }));

// Read only files in the public documentation manifest at build time.
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = DOCS.find(doc => doc.slug === slug);
  if (!doc) return new Response("Document unavailable.", { status: 404 });
  const source = await readFile(path.join(process.cwd(), "docs", doc.file), "utf8");
  return new Response(source, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Vary: "Accept",
      Link: `<${SITE_URL}/docs/${doc.slug}>; rel="canonical"`,
    },
  });
}
