"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type Group = { group: string; docs: { slug: string; label: string; hue: string }[] };

/** The documentation sidebar: every document by group, with a filter. */
export function DocsNav({ groups }: { groups: Group[] }) {
  const pathname = usePathname();
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  return (
    <nav className="docs-nav" aria-label="Documentation">
      <Link href="/docs" className={`docs-nav-home${pathname === "/docs" ? " on" : ""}`}>Documentation</Link>
      <input className="text-input docs-filter" type="search" placeholder="Filter documents" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter documents" />
      {groups.map(({ group, docs }) => {
        const shown = docs.filter((doc) => !query || doc.label.toLowerCase().includes(query));
        if (!shown.length) return null;
        return (
          <div key={group} className="docs-nav-group">
            <span className="docs-nav-label">{group}</span>
            {shown.map((doc) => (
              <Link key={doc.slug} href={`/docs/${doc.slug}`} className={pathname === `/docs/${doc.slug}` ? "on" : undefined} style={{ ["--hue" as string]: doc.hue }}>
                {doc.label}
              </Link>
            ))}
          </div>
        );
      })}
    </nav>
  );
}
