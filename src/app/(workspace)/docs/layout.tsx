import { DocsNav } from "@/components/docs-nav";
import { DOCS, DOC_GROUPS } from "@/lib/docs";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const groups = DOC_GROUPS.map((group) => ({ group, docs: DOCS.filter((doc) => doc.group === group).map(({ slug, file, hue }) => ({ slug, label: labelOf(file), hue })) }));
  return (
    <div className="docs-frame">
      <DocsNav groups={groups} />
      <div className="docs-main">{children}</div>
    </div>
  );
}

function labelOf(file: string): string {
  const names: Record<string, string> = {
    "architecture.md": "Architecture",
    "code-map.md": "Code map",
    "operations.md": "Build, deploy and run",
    "api.md": "API",
    "database.md": "Database",
    "cost-engines.md": "Cost engines",
    "roi-engine.md": "ROI engine",
    "ai-costs.md": "AI cost engine",
  };
  return names[file] ?? file;
}
