import { markdownDocument } from "@/lib/agent/negotiate";

export function GET() {
  return new Response(markdownDocument("/") ?? "", {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Vary": "Accept",
      "Cache-Control": "public, max-age=300",
    },
  });
}
