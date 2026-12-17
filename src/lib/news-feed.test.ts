import { describe, expect, it } from "vitest";
import { allowedArticleUrl, COSTING_LIBRARY, fetchOfficialUpdates, parseRss, plainText } from "./news-feed";

const SAMPLE = `<?xml version="1.0"?><rss version="2.0"><channel><title>Azure service updates</title>
<item><title>[Launched] Generally Available: Measure Synchronization Lag for Azure SQL Database Geo Replicas in the Azure Portal</title><link>https://azure.microsoft.com/updates?id=583252</link><description>Use the replication lag metric in Azure Monitor.</description><pubDate>Tue, 15 Dec 2026 19:03:39 Z</pubDate></item>
<item><title>Ignore me</title><link>javascript:alert(1)</link><description>no</description></item>
<item><title><![CDATA[Blog post]]></title><link>https://azure.microsoft.com/en-us/blog/example/</link><description><![CDATA[<p>Hello &amp; welcome.</p><p>The post Blog post appeared first on Microsoft Azure Blog.</p>]]></description><pubDate>Mon, 14 Dec 2026 17:00:00 +0000</pubDate></item>
</channel></rss>`;

describe("Microsoft news parsing", () => {
  it("keeps real Microsoft links and drops anything else", () => {
    const articles = parseRss(SAMPLE, "Azure service updates");
    expect(articles.map((article) => article.title)).toEqual([
      "[Launched] Generally Available: Measure Synchronization Lag for Azure SQL Database Geo Replicas in the Azure Portal",
      "Blog post",
    ]);
    expect(articles[1]?.summary).toBe("Hello & welcome.");
    expect(articles.every((article) => allowedArticleUrl(article.url))).toBe(true);
    expect(plainText("<p>A &lt; B</p>")).toBe("A < B");
  });

  it("points the costing library at Microsoft Learn and Azure", () => {
    expect(COSTING_LIBRARY.length).toBeGreaterThanOrEqual(5);
    expect(COSTING_LIBRARY.every((article) => allowedArticleUrl(article.url))).toBe(true);
  });

  it("reads the live Azure update and blog feeds", async () => {
    const updates = await fetchOfficialUpdates();
    expect(updates.length).toBeGreaterThan(0);
    for (const article of updates) {
      expect(article.title.length).toBeGreaterThan(8);
      expect(article.kind).toBe("update");
      expect(allowedArticleUrl(article.url)).toBe(true);
      expect(article.summary).not.toMatch(/appeared first on/i);
    }
  }, 25_000);
});
