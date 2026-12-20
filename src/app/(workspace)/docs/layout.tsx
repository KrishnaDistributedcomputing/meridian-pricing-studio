import { DocsNav } from "@/components/docs-nav";
import { DOCS, DOC_GROUPS } from "@/lib/docs";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const groups = DOC_GROUPS.map((group) => ({ group, docs: DOCS.filter((doc) => doc.group === group).map(({ slug, label, hue }) => ({ slug, label, hue })) }));
  return (
    <div className="docs-frame">
      <DocsNav groups={groups} />
      <div className="docs-main">{children}</div>
    </div>
  );
}
