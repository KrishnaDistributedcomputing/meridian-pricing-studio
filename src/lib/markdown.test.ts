import { describe, expect, it } from "vitest";
import { inline, renderMarkdown, slugify } from "./markdown";

describe("renderMarkdown", () => {
  it("renders headings, tables, lists, code and links", () => {
    const doc = renderMarkdown(`# Title\n\nFirst **bold** line with \`code\`.\n\n## Part one\n\n| A | B |\n| --- | --- |\n| 1 | [ROI](roi-engine.md) |\n\n- one\n- two\n\n1. first\n\n\`\`\`bash\nnpm test\n\`\`\``);
    expect(doc.title).toBe("Title");
    expect(doc.summary).toBe("First bold line with code.");
    expect(doc.headings).toEqual([{ id: "part-one", text: "Part one", level: 2 }]);
    expect(doc.html).toContain("<strong>bold</strong>");
    expect(doc.html).toContain('<a href="/docs/roi-engine">ROI</a>');
    expect(doc.html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(doc.html).toContain("<ol><li>first</li></ol>");
    expect(doc.html).toContain('<pre class="doc-code" data-lang="bash"><code>npm test</code></pre>');
  });

  it("nests indented list items and links upper-case document names", () => {
    const doc = renderMarkdown("# T\n\n- a\n  - a1\n  - a2\n- b\n\nSee [API](API.md).");
    expect(doc.html).toContain("<ul><li>a<ul><li>a1</li><li>a2</li></ul></li><li>b</li></ul>");
    expect(doc.html).toContain('<a href="/docs/api">API</a>');
  });

  it("escapes markup in text and keeps code literal", () => {
    expect(inline("<script>x</script> `a <b>`")).toBe("&lt;script&gt;x&lt;/script&gt; <code>a &lt;b&gt;</code>");
    expect(inline("[x](https://example.com)")).toContain('target="_blank"');
    expect(slugify("Build, deploy and run")).toBe("build-deploy-and-run");
  });
});
