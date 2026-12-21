import { SITE_URL } from "@/lib/agent/site";
import { markdownDocument } from "@/lib/agent/negotiate";

export function GET() {
  return new Response(markdownDocument("/") ?? "", {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Vary": "Accept",
      Link: `<${SITE_URL}/>; rel="canonical"`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
