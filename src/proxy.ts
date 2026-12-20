import { NextResponse, type NextRequest } from "next/server";
import { oldCalculatorLogin, CALCULATOR } from "@/lib/calculator-links";
import { gate } from "@/lib/agent/negotiate";

export function isPublicPath(pathname: string): boolean {
  return (
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname === "/" ||
    pathname === "/about" ||
    pathname === "/contact" ||
    pathname === "/privacy" ||
    pathname === "/login" ||
    pathname === "/guide" ||
    pathname === "/catalog" ||
    pathname.startsWith("/catalog/") ||
    pathname === "/reset-password" ||
    pathname.startsWith("/vm/") ||
    pathname === "/compare" ||
    pathname.startsWith("/compare/") ||
    pathname.startsWith("/shared") ||
    pathname === "/llms.txt" ||
    pathname === "/llms-full.txt" ||
    pathname === "/index.md" ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt" ||
    pathname.startsWith("/opengraph-image") ||
    pathname === "/icon.svg" ||
    pathname === "/favicon.ico"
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
  const decision = gate(pathname, request.headers.get("accept"), Boolean(request.cookies.get("meridian_session")));
  if (decision.action === "markdown") {
    return vary(new NextResponse(decision.body, {
      status: decision.status,
      headers: { "Content-Type": "text/markdown; charset=utf-8" },
    }));
  }
  if (decision.action === "login") {
    const url = request.nextUrl.clone();
    const next = `${pathname}${request.nextUrl.search}`;
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", next);
    return vary(NextResponse.redirect(url));
  }
  return vary(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
