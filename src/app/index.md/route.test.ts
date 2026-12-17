import { describe, expect, it } from "vitest";
import { markdownDocument } from "@/lib/agent/negotiate";
import { GET } from "./route";

describe("index markdown", () => {
  it("serves the homepage markdown", async () => {
    const response = GET();
    expect(response.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(response.headers.get("vary")).toBe("Accept");
    expect(await response.text()).toBe(markdownDocument("/"));
  });
});
