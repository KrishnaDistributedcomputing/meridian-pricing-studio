import { describe, expect, it } from "vitest";
import { usernameError } from "./account-policy";
import { usernameFromEmail } from "./signup";

describe("usernameFromEmail", () => {
  it("suggests a valid username from the email's local part", () => {
    expect(usernameFromEmail("Jane.Doe+azure@contoso.com")).toBe("jane.doe");
    expect(usernameFromEmail("j__smith--ops@x.io")).toBe("j.smith.ops");
    expect(usernameFromEmail("2fast_4you@x.io")).toBe("fast_4you");
    expect(usernameError(usernameFromEmail("Jane.Doe+azure@contoso.com"))).toBeNull();
    expect(usernameFromEmail("sam@northwind.com")).toBe("sam.northwind");
    expect(usernameError(usernameFromEmail("al@x-corp.io"))).toBeNull();
  });
  it("returns nothing usable for an empty or symbol-only start", () => {
    expect(usernameFromEmail("")).toBe("");
    expect(usernameFromEmail("@contoso.com")).toBe("");
  });
});
