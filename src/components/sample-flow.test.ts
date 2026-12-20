import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ARCHITECTURES, lineAmount } from "@/lib/demo/architectures";
import { createDisplayFormat } from "@/lib/display-format";
import { SampleFlow } from "./sample-flow";

const { money } = createDisplayFormat();

describe("sample architecture flows", () => {
  it.each(ARCHITECTURES)("maps every $id line to one node at the selected monthly rate", (architecture) => {
    for (const model of ["payg", "year-1", "ri-3"] as const) {
      const markup = renderToStaticMarkup(createElement(SampleFlow, { architecture, model }));
      const nodes = markup.split('data-role="').slice(1);
      expect(nodes).toHaveLength(architecture.lines.length);
      for (const line of architecture.lines) {
        const node = nodes.find(part => part.startsWith(line.role + '"'));
        expect(node).toContain(money(lineAmount(line, model), "USD"));
      }
      expect(markup.match(/From [^<]+ to /g)).toHaveLength(nodes.length - 1);
      expect(markup).toContain("Play flow");
    }
  });
});
