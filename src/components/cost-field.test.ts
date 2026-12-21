import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { availablePresets, CostField } from "./cost-field";

describe("Cost field shortcuts", () => {
  it("filters by the active range and precision without rounding or duplicating values", () => {
    const values = availablePresets([0,1,1.1,1.2,1.2,1.4,2],{min:1,max:1.3,step:0.2},"en-US");
    expect([...values.keys()]).toEqual(["1","1.2"]);
    expect([...availablePresets([0,1,2],{max:0},"en-US").keys()]).toEqual(["0"]);
  });
  it("preserves blank or zero and only one successful named control, including custom values", () => {
    for (const value of ["", "0", "7.25"]) {
      const html = renderToStaticMarkup(createElement(CostField,{
        label:"Discount", help:"Enter the negotiated percentage.", example:"10% off 100 saves 10.",
        presets:[{value:"",label:"Use the default"},0,10], onPick:()=>{},
        children:createElement("input",{type:"number",name:"discount",value,readOnly:true,"aria-describedby":"terms"}),
      }));
      expect(html.match(/name="discount"/g)).toHaveLength(1);
      expect(html).toContain('aria-describedby="terms ');
      expect(html).toContain("10% off 100");
      expect(html.includes('value="7.25"')).toBe(value === "7.25");
      expect(html).toContain('value="'+(value==="7.25"?"custom":value)+'" selected');
    }
  });
});
