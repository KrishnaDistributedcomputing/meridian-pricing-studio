import Link from "next/link";
import { CATALOG_PATH } from "@/lib/catalog-links";
import { isCalculator } from "@/lib/calculator-links";
import { HOME, isNavActive, type NavGroup } from "@/lib/nav";

export function NavIcon({ href }: { href: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (href === "/") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="m2 9 8-7 8 7M4 7.5V18h4v-6h4v6h4V7.5" {...common} />
  </svg>;
  if (href === "/#cost-models") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M3 17V9h3v8zm6 0V3h3v14zm6 0V6h3v11z" {...common} />
  </svg>;
  if (href === "/about") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="8" {...common} /><path d="M9 9h1v5m-1 0h2m-1-8v.3" {...common} />
  </svg>;
  if (href === "/docs") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M2 4q4-2 8 0 4-2 8 0v13q-4-2-8 0-4-2-8 0zm8 0v13" {...common} />
  </svg>;
  if (href === "/engines") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <rect x="4" y="2" width="12" height="16" rx="2" {...common} />
    <path d="M7 6h6m-6 4h.2m2.8 0h.2m2.8 0h.2M7 14h.2m2.8 0h.2m2.8 0h.2" {...common} />
  </svg>;
  if (href === "/assistant") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M4 3h12q2 0 2 2v8q0 2-2 2H9l-5 3v-3q-2 0-2-2V5q0-2 2-2ZM6 7h8M6 11h5" {...common} />
  </svg>;
  if (href === "/agents") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M6 4v4m8-4v4M4 8h12v2a6 6 0 0 1-12 0Zm6 8v2" {...common} />
  </svg>;
  if (href === "/demo") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" {...common} /><path d="M8 6.5v7l5.5-3.5z" {...common} />
  </svg>;
  if (href === "/compare") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M2 4h6v12H2zM12 4h6v12h-6zM4 13h2m8 0h2" {...common} />
  </svg>;
  if (href === "/overview") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1" {...common} />
        <rect x="11" y="3" width="6" height="6" rx="1" {...common} />
        <rect x="3" y="11" width="6" height="6" rx="1" {...common} />
        <rect x="11" y="11" width="6" height="6" rx="1" {...common} />
      </svg>
    );
  }
  if (href === "/studio/changes") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 3.5h7l3 3V16.5H5z" {...common} />
        <path d="M12 3.5V7h3M7.5 10h5M7.5 13h5" {...common} />
      </svg>
    );
  }
  if (href === "/architectures") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M7 2h6v5H7zM2 13h6v5H2zM12 13h6v5h-6zM10 7v3m-5 3v-3h10v3" {...common} />
  </svg>;
  if (href === "/fabric" || href === "/avd") return <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={href === "/fabric" ? "m2 6 8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4" : "M2 3h16v11H2zM7 17h6m-3-3v3"} {...common} />
  </svg>;
  if (href === "/feedback") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 4.5h12v8.5H9l-3.5 3v-3H4z" {...common} />
        <path d="M7 8h6M7 10.5h4" {...common} />
      </svg>
    );
  }
  if (href === "/audit") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="6.5" {...common} />
        <path d="M10 6.5V10l2.5 1.5" {...common} />
      </svg>
    );
  }
  if (href === "/organization") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="7.5" cy="7.5" r="2.5" {...common} />
        <circle cx="13.5" cy="8.5" r="2" {...common} />
        <path d="M3 16c.5-2.6 2.3-4 4.5-4s4 1.4 4.5 4M12.5 12.2c1.9-.2 3.6.9 4.2 3.3" {...common} />
      </svg>
    );
  }
  if (href === "/customers") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3.5 16.5V5.5h7v11M10.5 8.5h6v8" {...common} />
        <path d="M6 8h2M6 11h2M6 14h2M13 11h1.5M13 14h1.5M2.5 16.5h15" {...common} />
      </svg>
    );
  }
  if (href === "/studio" || isCalculator(href)) {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 14.5l4.2-4.2 2.1 2.1L15 7.7" {...common} />
        <path d="M12.2 7.5H15V10" {...common} />
      </svg>
    );
  }
  if (href === "/estimates") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 5.5h12M4 10h12M4 14.5h8" {...common} />
      </svg>
    );
  }
  if (href === CATALOG_PATH) {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="9" cy="9" r="4.5" {...common} />
        <path d="M12.5 12.5L16 16" {...common} />
      </svg>
    );
  }
  if (href === "/guide") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 4.5h6.5a2.5 2.5 0 0 1 2.5 2.5V16H7.2A2.2 2.2 0 0 0 5 18.2z" {...common} />
        <path d="M5 4.5A2.2 2.2 0 0 1 7.2 6.7H14" {...common} />
      </svg>
    );
  }
  if (href === "/capacity") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="3.5" y="4" width="13" height="4" rx="1" {...common} />
        <rect x="3.5" y="12" width="13" height="4" rx="1" {...common} />
        <path d="M6 6h.01M6 14h.01" {...common} />
      </svg>
    );
  }
  if (href === "/azure-resources") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 15a3.5 3.5 0 0 1-.4-7 5.5 5.5 0 0 1 10.8.6A3.2 3.2 0 0 1 15 15Z" {...common} />
      </svg>
    );
  }
  if (href === "/settings") {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 6.5h12M4 10h12M4 13.5h8" {...common} />
        <circle cx="13" cy="6.5" r="1.4" {...common} />
        <circle cx="8" cy="13.5" r="1.4" {...common} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="2" {...common} />
      <path d="M10 3.5v2M10 14.5v2M3.5 10h2M14.5 10h2M5.2 5.2l1.4 1.4M13.4 13.4l1.4 1.4M14.8 5.2l-1.4 1.4M6.6 13.4l-1.4 1.4" {...common} />
    </svg>
  );
}

type Props = {
  groups: NavGroup[];
  pathname: string;
  onNavigate: (href: string) => void;
  home?: boolean;
  hash?: string;
  ask?: string;
  customers?: string;
};

export function NavLinks({ groups, pathname, onNavigate, home, hash, ask, customers }: Props) {
  return (
    <>
      {home && <Link href={HOME.href} aria-current={isNavActive(pathname, HOME.href, hash) ? "page" : undefined}
        onNavigate={() => onNavigate(HOME.href)}><NavIcon href="/" />{HOME.label}</Link>}
      {groups.map((group, index) => (
        <div key={group.label ?? index} className="nav-group" role="group" aria-label={group.label ?? undefined}>
          {group.label && <div className="nav-heading" aria-hidden="true">{group.label}</div>}
          {group.items.map(link => {
            const href = link.href === "/assistant" && ask ? ask : link.entry ?? link.href;
            const current = isNavActive(pathname, link.href, hash);
            // Native anchors emit hashchange on the homepage and preserve the current diagram selection.
            const local = (pathname === "/" && href === "/#cost-models") || (pathname === "/about" && link.href === "/about");
            const content = <><NavIcon href={link.href} />{link.href === "/customers" && customers ? customers : link.label}</>;
            return local ? (
              <a key={link.href} href={href.slice(href.indexOf("#"))} title={link.hint}
                aria-current={current ? "page" : undefined} onClick={() => onNavigate(href)}>{content}</a>
            ) : (
              <Link key={link.href} href={href} prefetch={false} title={link.hint}
                aria-current={current ? "page" : undefined} onNavigate={() => onNavigate(href)}>{content}</Link>
            );
          })}
        </div>
      ))}
    </>
  );
}
