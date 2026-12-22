import { NextResponse, type NextRequest } from "next/server";
import { CATALOG_ENTRY, CATALOG_PATH } from "@/lib/catalog-links";
import { oldCalculatorLogin, CALCULATOR } from "@/lib/calculator-links";
import { gate, isMachinePath } from "@/lib/agent/negotiate";
import { isPrivatePath, SITE_URL } from "@/lib/agent/site";

export function isPublicPath(pathname: string): boolean {
  return (
    isMachinePath(pathname) ||
    ["/", "/demo", "/agents", "/about", "/contact", "/privacy", "/guide", "/ai", "/engines", "/fabric", "/avd", CATALOG_PATH, CATALOG_ENTRY, "/compare", "/docs", "/architectures"].includes(pathname) ||
    ["/vm/", "/compare/", "/architectures/", "/docs/", "/markdown/"].some(prefix => pathname.startsWith(prefix))
  );
}

function vary(response: NextResponse) {
  response.headers.set("Vary", "Accept");
  return response;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // The old shared login URL now has a short, same-origin destination.
  // Keep OAuth failures, other return paths and account creation intact.
  if ((request.method === "GET" || request.method === "HEAD") && oldCalculatorLogin(pathname, request.nextUrl.searchParams)) {
    const url = request.nextUrl.clone();
    url.pathname = CALCULATOR;
    url.search = "";
    return NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "private, no-store" } });
  }
  if (isPrivatePath(pathname)) {
    // No Markdown fallback for account pages, token URLs or data endpoints.
    const response = NextResponse.next();
    response.headers.set("X-Robots-Tag", "noindex, nofollow, nosnippet");
    return vary(response);
  }
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  const decision = gate(pathname, request.headers.get("accept"), Boolean(request.cookies.get("meridian_session")));
  if (decision.action === "markdown") {
    return vary(new NextResponse(decision.body, {
      status: decision.status,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "no-store",
        ...(decision.status === 200 ? { Link: `<${SITE_URL}${pathname === CATALOG_ENTRY ? CATALOG_PATH : pathname}>; rel="canonical"` } : { "X-Robots-Tag": "noindex" }),
      },
    }));
  }
  if (decision.action === "document") {
    const url = request.nextUrl.clone();
    url.pathname = "/markdown/" + decision.slug;
    url.search = "";
    return vary(NextResponse.rewrite(url));
  }
  return vary(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
